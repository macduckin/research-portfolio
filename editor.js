const fieldsForSharing = new Map();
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

  fieldsForSharing.set(form.dataset.response, {
    form,
    editShared(value) {
      showEditor(value);
    },
    draft() {
      if (editor.hidden) return savedValue;
      if (!input.innerText?.trim() && !input.value?.trim()) return '';
      return isRich ? richPrefix + sanitize(input.innerHTML) : input.value;
    },
  });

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

const collaborationService = 'https://kazakhstan-facial-recognition-research.capableladle1024.chatgpt.site';
const invitationStorageKey = 'research-portfolio:collaboration-access';
const pageName = location.pathname.split('/').pop().replace(/\.html$/, '') || 'index';

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function action(label, handler) {
  const control = element('button', label);
  control.type = 'button';
  control.addEventListener('click', handler);
  return control;
}

function manageInvitationToken() {
  const granted = new URLSearchParams(location.hash.slice(1)).get('edit');
  if (granted && /^[a-f0-9]{64}$/.test(granted)) {
    history.replaceState(history.state, '', location.pathname + location.search);
    try { localStorage.setItem(invitationStorageKey, granted); } catch {}
    return granted;
  }
  try { return localStorage.getItem(invitationStorageKey); } catch { return null; }
}

async function connectPortfolio() {
  let token = manageInvitationToken();
  let viewer = null;
  const section = element('section', null, 'writing-section shared-replies');
  const heading = element('h2', 'Responses');
  const status = element('p', null, 'shared-status');
  status.setAttribute('role', 'status');
  const tools = element('div', null, 'shared-tools');
  const list = element('ul', null, 'reply-list');
  section.append(heading, status, tools, list);
  document.querySelector('main').append(section);

  async function api(route, data) {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (data) headers['Content-Type'] = 'application/json';
    const response = await fetch(collaborationService + route, {
      headers,
      method: data ? 'POST' : 'GET',
      body: data ? JSON.stringify(data) : undefined,
      cache: 'no-store',
    });
    const packet = await response.json();
    if (!response.ok) throw Error(packet.error || 'The shared service is unavailable.');
    return packet;
  }

  function perform(button, work, notice = status) {
    return async () => {
      button.disabled = true;
      notice.textContent = '';
      try {
        await work();
      } catch (error) {
        notice.textContent = error.message || 'Please try again.';
      } finally {
        button.disabled = false;
      }
    };
  }

  const fieldViews = new Map();
  for (const [id, editor] of fieldsForSharing) {
    editor.form.hidden = true;
    const display = element('div', null, 'response-text formatted-text');
    display.hidden = true;
    const controls = element('div', null, 'response-actions shared-field-actions');
    controls.hidden = true;
    const fieldStatus = element('p', null, 'shared-status');
    fieldStatus.setAttribute('role', 'status');
    const published = element('div', null, 'published-response');
    published.append(display, controls, fieldStatus);
    editor.form.before(published);
    let revision = 0;
    let current = '';

    function showField(field) {
      revision = field?.revision ?? 0;
      current = field?.body ?? '';
      renderValue(display, current);
      display.hidden = !current;
      editPublished.hidden = !current;
      clearPublished.hidden = !current;
    }

    async function publish(body) {
      const result = await api('/api/field', {id, body, revision});
      showField(result);
      fieldStatus.textContent = body === null ? 'Published text removed.' : 'Published. Anyone with the site link can read it.';
    }

    const publishDraft = action('Publish text', (event) => {
      const button = event.currentTarget;
      return perform(button, async () => {
        const body = editor.draft();
        if (!body) throw Error('Enter some text first.');
        await publish(body);
      }, fieldStatus)();
    });
    const editPublished = action('Load published text into editor', () => editor.editShared(current));
    const clearPublished = action('Remove published text', (event) => {
      if (!window.confirm('Remove this text from the public site?')) return;
      return perform(event.currentTarget, () => publish(null), fieldStatus)();
    });
    controls.append(editPublished, clearPublished);
    editor.form.after(publishDraft);
    publishDraft.classList.add('publish-draft');
    publishDraft.hidden = true;
    fieldViews.set(id, (field) => {
      showField(field);
      controls.hidden = !viewer;
      publishDraft.hidden = !viewer;
      editor.form.hidden = !viewer;
      if (viewer) editor.form.querySelector('.response-actions').append(publishDraft);
    });
  }

  function textField(label, multiline, limit) {
    const wrapper = element('label', label, 'shared-label');
    const input = element(multiline ? 'textarea' : 'input');
    input.required = true;
    input.maxLength = limit;
    wrapper.append(input);
    return {wrapper, input};
  }

  function replyForm(reply = null) {
    const form = element('form', null, 'reply-form');
    const {wrapper, input} = textField(reply ? 'Edit your response' : 'Leave a response', true, 5000);
    if (reply) input.value = reply.body;
    const submit = element('button', reply ? 'Save response' : 'Post response');
    submit.type = 'submit';
    form.append(wrapper, submit);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      return perform(submit, async () => {
        const body = input.value.trim();
        if (!body) throw Error('Enter a response first.');
        await api(reply ? '/api/reply/edit' : '/api/reply', reply ? {id: reply.id, body} : {page: pageName, body});
        if (!reply) input.value = '';
        await refresh();
        status.textContent = 'Response published.';
      })();
    });
    return form;
  }

  function showReply(reply) {
    const item = element('li');
    const label = element('strong', reply.author_name);
    const time = element('time', new Date(reply.created).toLocaleDateString());
    time.dateTime = reply.created;
    const content = element('p', reply.body, 'response-text');
    item.append(label, time, content);
    if (reply.editable) {
      const controls = element('div', null, 'response-actions');
      controls.append(
        action('Edit response', () => {
          const editor = replyForm(reply);
          controls.replaceWith(editor);
          editor.querySelector('textarea').focus();
        }),
        action('Delete response', (event) => {
          if (!window.confirm('Delete this response from the public site?')) return;
          return perform(event.currentTarget, async () => {
            await api('/api/reply/remove', {id: reply.id});
            await refresh();
          })();
        }),
      );
      item.append(controls);
    }
    return item;
  }

  async function addInvitationManager() {
    const details = element('details', null, 'invite-manager');
    details.append(element('summary', 'Manage editor invitations'));
    const form = element('form');
    const label = textField('Editor name', false, 60);
    const submit = element('button', 'Create invitation');
    submit.type = 'submit';
    const resultLabel = textField('Private editor link', false, 1000);
    resultLabel.input.readOnly = true;
    resultLabel.wrapper.hidden = true;
    resultLabel.input.addEventListener('focus', () => resultLabel.input.select());
    const active = element('ul', null, 'reply-list');

    async function listInvitations() {
      const result = await api('/api/invitations');
      active.replaceChildren(...result.invitations.map((invite) => {
        const row = element('li', invite.label + ' ');
        row.append(action('Revoke', (event) => {
          if (!window.confirm('Revoke editing access for ' + invite.label + '?')) return;
          return perform(event.currentTarget, async () => {
            await api('/api/invitations/remove', {id: invite.id});
            await listInvitations();
          })();
        }));
        return row;
      }));
    }

    form.append(label.wrapper, submit);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      return perform(submit, async () => {
        const invite = await api('/api/invitations', {label: label.input.value});
        const link = new URL('https://macduckin.github.io/research-portfolio/');
        link.hash = 'edit=' + invite.token;
        resultLabel.input.value = link.href;
        resultLabel.wrapper.hidden = false;
        resultLabel.input.focus();
        label.input.value = '';
        await listInvitations();
      })();
    });
    details.append(form, resultLabel.wrapper, active);
    tools.append(details);
    await listInvitations();
  }

  let modeShown;
  async function refresh() {
    const state = await api('/api/state?page=' + encodeURIComponent(pageName));
    viewer = state.viewer;
    const fields = new Map(state.fields.map((field) => [field.id, field]));
    for (const [id, render] of fieldViews) render(fields.get(id));
    list.replaceChildren(...state.replies.map(showReply));
    list.hidden = !state.replies.length;
    const mode = viewer?.owner ? 'owner' : viewer ? 'editor' : 'public';
    if (modeShown === mode) return;
    modeShown = mode;
    tools.replaceChildren();
    if (viewer) {
      tools.append(replyForm());
      if (viewer.owner) await addInvitationManager();
      tools.append(action('Exit editing', () => {
        try { localStorage.removeItem(invitationStorageKey); } catch {}
        token = null;
        refresh().catch((error) => { status.textContent = error.message; });
      }));
    } else if (token) {
      status.textContent = 'This editing invitation is invalid or was revoked.';
    } else {
      tools.append(element('p', 'Invited editors can leave responses.'));
    }
  }

  try {
    await refresh();
  } catch {
    status.textContent = 'Shared content is temporarily unavailable.';
    tools.append(action('Retry', (event) => perform(event.currentTarget, refresh)()));
  }
}

connectPortfolio();
