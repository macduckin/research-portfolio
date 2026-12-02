const storagePrefix = 'research-portfolio:v1:';
const richPrefix = '\u0000rich:';
const inkColors = [
  ['Black', '#1d2320'], ['Green', '#254d3e'], ['Blue', '#1b4b85'],
  ['Red', '#9c2339'], ['Purple', '#663c86'],
];
const highlightColors = [
  ['None', 'transparent'], ['Yellow', '#fff0a9'], ['Green', '#d2edce'], ['Pink', '#f9dae3'],
];
const allowedTags = new Set(['b', 'strong', 'i', 'em', 'u', 's', 'strike', 'sub', 'sup',
  'div', 'p', 'br', 'ul', 'ol', 'li', 'span', 'font']);
const discardedTags = new Set(['script', 'style', 'iframe', 'object', 'svg', 'math', 'template', 'noscript']);
const cssProbe = document.createElement('span');

function normalizeColor(value) {
  cssProbe.style.color = '';
  cssProbe.style.color = value;
  return cssProbe.style.color;
}

const safeInk = new Set(inkColors.map(([, color]) => normalizeColor(color)));
const safeHighlight = new Set(highlightColors.map(([, color]) => normalizeColor(color)));

function sanitize(html) {
  const source = document.createElement('template');
  source.innerHTML = html;
  const result = document.createElement('template');

  function copyChildren(from, to) {
    for (const child of from.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        to.append(document.createTextNode(child.data));
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE || child.namespaceURI !== 'http://www.w3.org/1999/xhtml'
          || discardedTags.has(child.localName)) continue;
      if (!allowedTags.has(child.localName)) {
        copyChildren(child, to);
        continue;
      }

      const element = document.createElement(child.localName === 'font' ? 'span' : child.localName);
      const color = normalizeColor(child.style.color || child.getAttribute('color') || '');
      const background = normalizeColor(child.style.backgroundColor);
      if (safeInk.has(color)) element.style.color = color;
      if (safeHighlight.has(background)) element.style.backgroundColor = background;
      if (child.style.fontWeight === 'bold' || child.style.fontWeight === '700') element.style.fontWeight = 'bold';
      if (child.style.fontStyle === 'italic') element.style.fontStyle = 'italic';
      if (child.style.textDecorationLine === 'underline') element.style.textDecorationLine = 'underline';
      copyChildren(child, element);
      to.append(element);
    }
  }

  copyChildren(source.content, result.content);
  return result.innerHTML;
}

function makeRichEditor(textarea, label) {
  const input = document.createElement('div');
  input.id = textarea.id;
  input.className = 'rich-input formatted-text';
  input.contentEditable = 'true';
  input.setAttribute('role', 'textbox');
  input.setAttribute('aria-multiline', 'true');
  input.setAttribute('aria-label', label);
  input.style.minHeight = (textarea.rows * 1.6 + 1.5) + 'em';

  const toolbar = document.createElement('div');
  toolbar.className = 'format-controls';
  toolbar.setAttribute('role', 'group');
  toolbar.setAttribute('aria-label', 'Formatting for ' + label);
  let lastRange;

  function rememberSelection() {
    const selection = window.getSelection();
    if (selection.rangeCount > 0 && input.contains(selection.anchorNode) && input.contains(selection.focusNode)) {
      lastRange = selection.getRangeAt(0).cloneRange();
    }
  }

  function format(command, value = null) {
    input.focus({preventScroll: true});
    const selection = window.getSelection();
    if (lastRange && input.contains(lastRange.commonAncestorContainer)) {
      selection.removeAllRanges();
      selection.addRange(lastRange);
    }
    document.execCommand('styleWithCSS', false, true);
    document.execCommand(command, false, value);
    rememberSelection();
  }

  for (const [text, name, command] of [
    ['B','Bold','bold'], ['I','Italic','italic'], ['U','Underline','underline'],
    ['• List','Bulleted list','insertUnorderedList'], ['1. List','Numbered list','insertOrderedList'],
    ['Undo','Undo','undo'], ['Redo','Redo','redo'], ['Clear','Clear formatting','removeFormat'],
  ]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.setAttribute('aria-label', name);
    button.title = name;
    button.addEventListener('pointerdown', (event) => event.preventDefault());
    button.addEventListener('click', () => format(command));
    toolbar.append(button);
  }

  for (const [labelText, command, palette] of [
    ['Text color', 'foreColor', inkColors],
    ['Highlight', 'hiliteColor', highlightColors],
  ]) {
    const select = document.createElement('select');
    select.setAttribute('aria-label', labelText);
    select.append(new Option(labelText, ''));
    for (const [name, color] of palette) select.append(new Option(name, color));
    select.addEventListener('change', () => {
      if (select.value) format(command, select.value);
      select.value = '';
    });
    toolbar.append(select);
  }

  document.addEventListener('selectionchange', rememberSelection);
  input.addEventListener('paste', (event) => {
    event.preventDefault();
    const html = event.clipboardData.getData('text/html');
    const formatted = html && sanitize(html);
    if (formatted) document.execCommand('insertHTML', false, formatted);
    else document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
  });
  input.addEventListener('drop', (event) => event.preventDefault());

  if (textarea.hasAttribute('data-indent')) {
    input.setAttribute('aria-describedby', textarea.getAttribute('aria-describedby'));
    let leaveOnTab = false;
    input.addEventListener('blur', () => { leaveOnTab = false; });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') leaveOnTab = true;
      if (event.key !== 'Tab' || leaveOnTab || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
      event.preventDefault();
      document.execCommand('insertText', false, '\t');
    });
  }

  textarea.labels[0].remove();
  textarea.replaceWith(toolbar, input);
  return input;
}

function renderValue(element, value) {
  if (value.startsWith(richPrefix)) {
    element.innerHTML = sanitize(value.slice(richPrefix.length));
  } else if ('value' in element) {
    element.value = value;
  } else {
    element.textContent = value;
  }
}

for (const form of document.querySelectorAll('[data-response]')) {
  const key = storagePrefix + form.dataset.response;
  const editor = form.querySelector('.response-editor');
  const original = form.elements.response;
  const label = original.labels[0].textContent;
  const isRich = original.localName === 'textarea';
  const input = isRich ? makeRichEditor(original, label) : original;
  const display = form.querySelector('.response-text');
  const save = form.querySelector('[type="submit"]');
  const edit = form.querySelector('[data-edit]');
  const remove = form.querySelector('[data-delete]');
  const status = form.querySelector('[role="status"]');
  let savedValue = '';

  if (isRich) {
    const block = document.createElement('div');
    for (const attribute of display.attributes) block.setAttribute(attribute.name, attribute.value);
    block.classList.add('formatted-text');
    display.replaceWith(block);
  }
  const output = form.querySelector('.response-text');

  function announce(message, visible = false) {
    status.classList.toggle('sr-only', !visible);
    status.textContent = message;
  }

  function showSaved(value) {
    savedValue = value;
    renderValue(output, value);
    editor.hidden = true;
    output.hidden = false;
    save.hidden = true;
    edit.hidden = false;
    remove.hidden = false;
  }

  function showEditor(value) {
    renderValue(input, value);
    editor.hidden = false;
    output.hidden = true;
    save.hidden = false;
    edit.hidden = true;
    remove.hidden = true;
    input.focus();
  }

  try {
    const stored = window.localStorage.getItem(key);
    if (stored !== null) showSaved(stored);
  } catch {
    announce('Draft storage is unavailable in this browser.', true);
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = isRich ? input.innerText : input.value;
    if (!text.trim()) {
      input.setAttribute('aria-invalid', 'true');
      announce('Enter some text before saving.', true);
      input.focus();
      return;
    }

    const value = isRich ? richPrefix + sanitize(input.innerHTML) : input.value;
    try {
      window.localStorage.setItem(key, value);
      showSaved(value);
      output.focus();
      announce('Saved in this browser.');
    } catch {
      announce('Saving failed. Your text is still in the editor.', true);
    }
  });

  input.addEventListener('input', () => {
    if (input.hasAttribute('aria-invalid')) {
      input.removeAttribute('aria-invalid');
      announce('');
    }
  });
  edit.addEventListener('click', () => showEditor(savedValue));
  remove.addEventListener('click', () => {
    if (!window.confirm('Delete the saved text for “' + label + '”?')) return;
    try {
      window.localStorage.removeItem(key);
      savedValue = '';
      showEditor('');
      announce('Deleted.');
    } catch {
      announce('Deleting failed. Your saved text is still here.', true);
    }
  });
}
