(() => {
  function isVisible(el) {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    const style = window.getComputedStyle(el);
    return rect.width > 40 && rect.height > 20 && style.visibility !== 'hidden' && style.display !== 'none';
  }

  function findPromptInput() {
    const textareas = Array.from(document.querySelectorAll('textarea')).filter(isVisible);
    if (textareas.length > 0) {
      // Prefer the largest visible textarea (usually the main Flow prompt composer)
      textareas.sort((a, b) => b.getBoundingClientRect().width * b.getBoundingClientRect().height - a.getBoundingClientRect().width * a.getBoundingClientRect().height);
      return textareas[0];
    }

    const editables = Array.from(
      document.querySelectorAll('[contenteditable="true"], [role="textbox"]'),
    ).filter(isVisible);
    if (editables.length > 0) {
      editables.sort((a, b) => b.getBoundingClientRect().width * b.getBoundingClientRect().height - a.getBoundingClientRect().width * a.getBoundingClientRect().height);
      return editables[0];
    }
    return null;
  }

  function fillPromptElement(el, promptText) {
    el.focus();
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
      if (descriptor && descriptor.set) {
        descriptor.set.call(el, promptText);
      } else {
        el.value = promptText;
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      el.textContent = promptText;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: promptText }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    const prevOutline = el.style.outline;
    el.style.outline = '2px solid #f59e0b';
    setTimeout(() => {
      el.style.outline = prevOutline;
    }, 1800);
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || msg.type !== 'FLOWSTAGE_FILL_PROMPT') return;
    const target = findPromptInput();
    if (!target) {
      sendResponse({ ok: false, reason: '未在当前页面找到提示词输入框（提示词已复制到剪贴板，请直接 Ctrl/Cmd+V 粘贴）' });
      return;
    }
    try {
      fillPromptElement(target, String(msg.prompt || ''));
      sendResponse({ ok: true });
    } catch (err) {
      sendResponse({ ok: false, reason: err instanceof Error ? err.message : 'FILL_FAILED' });
    }
  });
})();
