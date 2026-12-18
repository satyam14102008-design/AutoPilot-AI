import type { ContentCommand } from '@/lib/protocol';
import { setAutoBanner } from './banner';
import {
  closeReviewModal,
  dismissCompletionModal,
  extractCurrentQuestion,
  findActionButton,
  findConceptCheckModal,
  inspectCurrentPage,
  openNextPendingTopic,
} from './extractor';
import { clearOptionHighlights, highlightOptionElement } from './highlighter';
import { initInPageOverlay } from './overlay';

const GLOBAL_FLAG = '__autopilotAiContentLoaded';

if (!(window as unknown as Record<string, boolean>)[GLOBAL_FLAG]) {
  (window as unknown as Record<string, boolean>)[GLOBAL_FLAG] = true;

  let cachedOptions = extractCurrentQuestion().options;
  initInPageOverlay();

  chrome.runtime.onMessage.addListener(
    (message: ContentCommand, _sender, sendResponse) => {
      if (!message || typeof message !== 'object' || !('type' in message)) {
        return false;
      }

      try {
        switch (message.type) {
          case 'PAGE_INSPECT': {
            const info = inspectCurrentPage(
              message.gradedIndicators,
              message.manuallyMarkedGraded
            );
            sendResponse({ ok: true, data: info });
            break;
          }

          case 'QUESTION_EXTRACT': {
            const extracted = extractCurrentQuestion();
            cachedOptions = extracted.options;
            sendResponse({ ok: true, data: extracted.question });
            break;
          }

          case 'OPTION_HIGHLIGHT': {
            if (!cachedOptions.length) {
              cachedOptions = extractCurrentQuestion().options;
            }
            const target = cachedOptions.find((o) => o.option.index === message.optionIndex);
            highlightOptionElement(target?.element ?? null, message.enabled);
            sendResponse({ ok: true });
            break;
          }

          case 'HIGHLIGHT_CLEAR': {
            clearOptionHighlights();
            sendResponse({ ok: true });
            break;
          }

          case 'ACTION_SELECT_OPTION': {
            const extracted = extractCurrentQuestion();
            cachedOptions = extracted.options;
            const target = cachedOptions.find((o) => o.option.index === message.optionIndex);
            if (!target) {
              sendResponse({
                ok: false,
                error: `Option ${message.optionIndex + 1} could not be found in the Concept Check modal.`,
              });
              break;
            }
            target.element.scrollIntoView({ behavior: 'auto', block: 'center' });
            target.element.click();
            sendResponse({ ok: true, data: { label: target.option.label } });
            break;
          }

          case 'ACTION_CLICK_NEXT_OR_SUBMIT': {
            const modal = findConceptCheckModal();
            if (!modal) {
              sendResponse({ ok: true, data: { clicked: false } });
              break;
            }
            const btn = findActionButton(modal, 'next_or_submit');
            if (!btn) {
              sendResponse({ ok: true, data: { clicked: false } });
              break;
            }
            const isDisabled =
              (btn.element instanceof HTMLButtonElement && btn.element.disabled) ||
              btn.element.getAttribute('aria-disabled') === 'true' ||
              btn.element.hasAttribute('disabled') ||
              window.getComputedStyle(btn.element).pointerEvents === 'none';
            if (isDisabled) {
              sendResponse({
                ok: false,
                error: `The "${btn.label}" button is still disabled.`,
              });
              break;
            }
            clearOptionHighlights();
            btn.element.scrollIntoView({ behavior: 'auto', block: 'nearest' });
            btn.element.click();
            sendResponse({
              ok: true,
              data: { clicked: true, label: btn.label, wasSubmit: btn.isSubmit },
            });
            break;
          }

          case 'ACTION_DISMISS_COMPLETION': {
            clearOptionHighlights();
            const result = dismissCompletionModal();
            sendResponse({ ok: true, data: result });
            break;
          }

          case 'ACTION_CLOSE_REVIEW': {
            clearOptionHighlights();
            const result = closeReviewModal();
            sendResponse({ ok: true, data: result });
            break;
          }

          case 'ACTION_OPEN_NEXT_TOPIC': {
            const result = openNextPendingTopic(
              message.skipTopicTitles,
              Boolean(message.forceNextContainer)
            );
            sendResponse({ ok: true, data: result });
            break;
          }

          case 'AUTO_BANNER_SET': {
            setAutoBanner(message.active, message.statusText, message.reason);
            sendResponse({ ok: true });
            break;
          }

          default:
            sendResponse({ ok: false, error: 'Unsupported content command.' });
        }
      } catch (err) {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : 'Content script error.',
        });
      }

      return false;
    }
  );
}
