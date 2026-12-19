import { Editor, Node } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Table, TableRow, TableCell, TableHeader } from '@tiptap/extension-table';
import Image from '@tiptap/extension-image';
import { Markdown } from '@tiptap/markdown';
import { Paragraph } from '@tiptap/extension-paragraph';
import { Link } from '@tiptap/extension-link';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

const byId = id => document.getElementById(id);
const validURL = url => /^(?:https:\/\/|\/(?![\\/])|#)/i.test(url) &&
  !/[\u0000-\u001f\\]/.test(url) && URL.canParse(url, location.origin);
const validMedia = url => validURL(url) && /^(?:https:\/\/|\/assets\/)/i.test(url);
const destination = url => url.replace(/[\s()|<>"]/g, encode => '%' + encode.charCodeAt(0).toString(16));
const label = text => (text || '').replace(/[\r\n]+/g, ' ').replace(/([\\[\]*_])/g, '\\$1');

function renderMedia({ attrs }) {
  return validMedia(attrs.src) ? '![' + label(attrs.alt) + '](' + destination(attrs.src) + ')' : label(attrs.alt);
}

const Photo = Image.extend({
  parseHTML: () => [{ tag: 'img[src]', getAttrs: node => validMedia(node.getAttribute('src')) ? {} : false }],
  renderMarkdown: renderMedia
});
const Video = Node.create({
  name: 'video', group: 'block', atom: true, draggable: true,
  addAttributes: () => ({
    src: { default: null },
    alt: { default: 'Видео', parseHTML: el => el.getAttribute('aria-label') }
  }),
  parseHTML: () => [{ tag: 'video[src]', getAttrs: node => validMedia(node.getAttribute('src')) ? {} : false }],
  renderHTML: ({ node }) => ['video', { src: node.attrs.src, 'aria-label': node.attrs.alt,
    controls: '', playsinline: '', preload: 'metadata' }],
  renderMarkdown: renderMedia
});

// Keep the existing storage format and the public renderer. Plain pasted text
// must stay literal even when it happens to start with a markup character.
const TextBlock = Paragraph.extend({
  renderMarkdown(node, helpers) {
    return helpers.renderChildren(node.content || [])
      .replace(/^( {0,3})(#{1,6}(?=\s|$)|[-+](?=\s|$)|-{3,}|={2,}|\|)/gm, '$1\\$2')
      .replace(/^( {0,3}\d{1,9})([.)])(?=\s|$)/gm, '$1\\$2');
  }
});
const Hyperlink = Link.extend({
  renderMarkdown(node, helpers) {
    const text = helpers.renderChildren(node);
    return validURL(node.attrs.href) ? '[' + text + '](' + destination(node.attrs.href) + ')' : text;
  }
}).configure({ openOnClick: false, autolink: false, linkOnPaste: false, isAllowedUri: validURL });

// A Markdown table has one header row and a single line of text in each cell.
const Grid = Table.extend({
  addProseMirrorPlugins() {
    return [...this.parent(), new Plugin({
      props: {
        decorations({ doc, selection }) {
          const { $from } = selection;
          for (let d = $from.depth; d > 0; d--) {
            if (['tableCell', 'tableHeader'].includes($from.node(d).type.name)) {
              return DecorationSet.create(doc, [Decoration.node($from.before(d), $from.after(d), { class: 'active-cell' })]);
            }
          }
          return null;
        }
      },
      // Adding a row above the header or deleting that header must also
      // change the visible cell styles before the article is saved.
      appendTransaction(changes, previous, state) {
        if (!changes.some(tr => tr.docChanged)) return null;
        const tr = state.tr;
        state.doc.descendants((node, pos) => {
          if (node.type.name !== 'table') return;
          node.forEach((row, rowOffset, index) => {
            const type = index ? state.schema.nodes.tableCell : state.schema.nodes.tableHeader;
            row.forEach((cell, cellOffset) => {
              if (cell.type !== type) tr.setNodeMarkup(pos + rowOffset + cellOffset + 2, type, cell.attrs);
            });
          });
          return false;
        });
        return tr.docChanged ? tr : null;
      }
    })];
  },
  renderMarkdown(node, helpers) {
    const rows = node.content.map(row => {
      const cells = row.content.map(cell => helpers.renderChildren(cell.content)
        .replace(/\s*\n\s*/g, ' ').trim().replace(/\\.|[|]/g, m => m === '|' ? '\\|' : m));
      return '| ' + cells.join(' | ') + ' |';
    });
    rows.splice(1, 0, '| ' + node.content[0].content.map(() => '---').join(' | ') + ' |');
    return rows.join('\n');
  }
}).configure({ renderWrapper: true, cellMinWidth: 96 });
const extensions = [
  StarterKit.configure({
    heading: { levels: [2, 3, 4, 5, 6] }, link: false, paragraph: false, underline: false
  }),
  TextBlock, Hyperlink, Photo, Video, Grid, TableRow,
  TableHeader.extend({ content: 'paragraph' }), TableCell.extend({ content: 'paragraph' }), Markdown
];

const icons = {
  undo: 'M9 5 4 10l5 5M4 10h10a6 6 0 0 1 0 12',
  redo: 'm15 5 5 5-5 5m5-5H10a6 6 0 0 0 0 12',
  bold: 'M6 4h7a4 4 0 0 1 0 8H6Zm0 8h8a4 4 0 0 1 0 8H6Z',
  italic: 'M10 4h9M5 20h9M15 4 9 20',
  strike: 'M18 7c-.6-2-2.6-3-6-3-5 0-7 4-4 6M6 17c1 4 11 5 12 0 .4-3-3-4-6-5M3 12h18',
  link: 'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2m3 6a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  bulletList: 'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
  orderedList: 'M10 6h11M10 12h11M10 18h11M3 5l1-1v5M2 15a2 2 0 1 1 3 2l-3 3h4',
  blockquote: 'M4 7h6v7H4Zm6 7q0 5-5 5M14 7h6v7h-6Zm6 7q0 5-5 5',
  table: 'M3 5q0-2 2-2h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2ZM3 9h18M3 15h18M9 9v12m6-12v12',
  media: 'M3 5q0-2 2-2h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2ZM4 18l5-5 3 3 5-6 4 5M10 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  horizontalRule: 'M3 12h18',
  deleteTable: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7'
};

window.createArticleEditor = function ({ changed, chooseFile, uploadFile, showError }) {
  const mount = byId('body');
  const camera = byId('camera');
  const dialog = byId('edit-value');
  const input = byId('edit-input');
  let editor, original, source, value, frame, editing;
  const buttons = new Map();

  function refresh() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!editor || editor.isDestroyed || !mount.clientWidth) return;
      const { selection } = editor.state;
      const { $from, empty, node } = selection;
      const inTable = editor.isActive('table');
      const media = ['video', 'image'].includes(node?.type.name);
      byId('table-tools').hidden = !inTable;
      byId('media-tools').hidden = !media;
      for (const [name, button] of buttons) {
        const heading = /^h[23]$/.test(name);
        const active = heading ? editor.isActive('heading', { level: Number(name[1]) }) : editor.isActive(name);
        if (button.hasAttribute('aria-pressed')) button.setAttribute('aria-pressed', String(active));
        if (name === 'undo' || name === 'redo') button.disabled = !editor.can()[name]();
        if (button.dataset.block) button.disabled = inTable;
      }
      const blank = empty && $from.depth === 1 && $from.parent.type.name === 'paragraph' && !$from.parent.content.size;
      camera.hidden = !blank;
      if (blank) {
        const line = editor.view.nodeDOM($from.before()).getBoundingClientRect();
        camera.style.top = (line.top - mount.parentElement.getBoundingClientRect().top + line.height / 2) + 'px';
      }
      mount.classList.toggle('empty', editor.isEmpty);
    });
  }

  function editValue(kind) {
    editing = kind;
    const link = kind === 'link';
    byId('edit-caption').textContent = link ? 'Ссылка' : kind === 'url' ? 'Фото или видео по ссылке' : 'Описание вложения';
    input.value = link ? editor.getAttributes('link').href || '' :
      kind === 'alt' ? editor.state.selection.node.attrs.alt || '' : '';
    input.placeholder = kind === 'alt' ? 'Краткое описание' : 'https://…';
    input.setCustomValidity('');
    byId('edit-help').textContent = kind === 'url' ? 'Прямая ссылка HTTPS на изображение, MP4 или WebM.' : '';
    byId('edit-remove').hidden = !link || !input.value;
    dialog.showModal();
    input.select();
  }

  byId('edit-cancel').onclick = () => dialog.close();
  byId('edit-remove').onclick = () => {
    dialog.close();
    editor.chain().focus().extendMarkRange('link').unsetLink().run();
  };
  input.oninput = () => input.setCustomValidity('');
  dialog.onclose = () => editor.commands.focus();
  dialog.querySelector('form').onsubmit = event => {
    event.preventDefault();
    const text = input.value.trim();
    const valid = editing === 'alt' || (editing === 'url' ? validMedia(text) : validURL(text));
    if (!valid) {
      input.setCustomValidity('Введите ссылку HTTPS или адрес на сайте.');
      input.reportValidity();
      return;
    }
    dialog.close();
    if (editing === 'alt') {
      editor.chain().focus().updateAttributes(editor.state.selection.node.type.name, { alt: text }).run();
    } else if (editing === 'url') {
      insertMedia(text, /\.(mp4|webm)($|[?#])/i.test(text));
    } else if (editor.state.selection.empty && !editor.isActive('link')) {
      editor.chain().focus().insertContent({ type: 'text', text, marks: [{ type: 'link', attrs: { href: text } }] }).run();
    } else editor.chain().focus().extendMarkRange('link').setLink({ href: text }).run();
  };

  function button(group, name, title, action, options = {}) {
    const el = document.createElement('button');
    el.type = 'button';
    el.dataset.command = name;
    if (options.block) el.dataset.block = 'true';
    el.title = title;
    el.setAttribute('aria-label', title);
    if (options.toggle) el.setAttribute('aria-pressed', 'false');
    if (icons[name]) el.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + icons[name] + '"/></svg>';
    if (options.caption) el.append(options.caption);
    if (options.separate) el.classList.add('separate');
    el.onmousedown = e => e.preventDefault();
    el.onclick = action;
    byId(group).append(el);
    buttons.set(name, el);
  }

  function tool(name, title, action, options) {
    button('tools', name, title, () => {
      if (name === 'link') return editValue('link');
      if (name === 'media') return chooseFile();
      action(editor.chain().focus()).run();
    }, options);
  }
  tool('undo', 'Отменить (Ctrl+Z)', c => c.undo());
  tool('redo', 'Повторить (Ctrl+Shift+Z)', c => c.redo());
  tool('h2', 'Заголовок раздела', c => c.toggleHeading({ level: 2 }), { toggle: true, caption: 'H2', block: true, separate: true });
  tool('h3', 'Подзаголовок', c => c.toggleHeading({ level: 3 }), { toggle: true, caption: 'H3', block: true });
  tool('bold', 'Жирный (Ctrl+B)', c => c.toggleBold(), { toggle: true, separate: true });
  tool('italic', 'Курсив (Ctrl+I)', c => c.toggleItalic(), { toggle: true });
  tool('strike', 'Зачёркнутый', c => c.toggleStrike(), { toggle: true });
  tool('link', 'Ссылка (Ctrl+K)', null, { toggle: true });
  tool('bulletList', 'Маркированный список', c => c.toggleBulletList(), { toggle: true, block: true, separate: true });
  tool('orderedList', 'Нумерованный список', c => c.toggleOrderedList(), { toggle: true, block: true });
  tool('blockquote', 'Цитата', c => c.toggleBlockquote(), { toggle: true, block: true });
  tool('horizontalRule', 'Разделитель', c => c.setHorizontalRule(), { block: true });
  tool('table', 'Вставить таблицу', c => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }), { block: true, separate: true, caption: 'Таблица' });
  tool('media', 'Добавить фото или видео', null, { block: true, caption: 'Медиа' });
  button('tools', 'url', 'Медиа по ссылке', () => editValue('url'), { block: true, caption: 'URL' });
  for (const [name, title, caption, group] of [
    ['addRowBefore', 'Добавить строку выше', '↑', 'Строка'],
    ['addRowAfter', 'Добавить строку ниже', '↓'],
    ['deleteRow', 'Удалить строку', '−'],
    ['addColumnBefore', 'Добавить столбец слева', '←', 'Столбец'],
    ['addColumnAfter', 'Добавить столбец справа', '→'],
    ['deleteColumn', 'Удалить столбец', '−'],
    ['deleteTable', 'Удалить таблицу']
  ]) {
    if (group) {
      const label = document.createElement('span');
      label.textContent = group;
      byId('table-tools').append(label);
    }
    button('table-tools', name, title, () => editor.chain().focus()[name]().run(), { caption });
  }
  button('media-tools', 'alt', 'Описание вложения', () => editValue('alt'), { caption: 'Описание' });
  button('media-tools', 'remove', 'Удалить из статьи', () => editor.chain().focus().deleteSelection().run(), { caption: 'Убрать из статьи' });
  camera.onclick = chooseFile;

  function handleFiles(data, pos) {
    const file = data?.files?.[0];
    if (!file) return false;
    if (data.files.length > 1) showError('Добавляйте файлы по одному.');
    else if (editor.isActive('table')) showError('Выберите строку вне таблицы для вставки файла.');
    else {
      if (pos != null) editor.commands.setTextSelection(pos);
      uploadFile(file);
    }
    return true;
  }
  function load(body) {
    editor?.destroy();
    source = value = body;
    // The reader wraps standalone media in paragraphs. In the editor these
    // are block nodes, so remove only the wrapper, preserving inline content.
    const html = document.createElement('template');
    html.innerHTML = window.DuckMarkdown.render(body).html;
    for (const media of html.content.querySelectorAll('p > :is(img,video):only-child')) {
      if (!media.parentElement.textContent.trim()) media.parentElement.replaceWith(media);
    }
    // TrailingNode would otherwise append this on the first click and make an
    // untouched post ending in a list, quote or table look like an unsaved edit.
    if (html.content.lastElementChild?.tagName !== 'P') html.content.append(document.createElement('p'));
    editor = new Editor({
      element: mount, extensions, injectCSS: false,
      content: html.innerHTML,
      enableInputRules: false, enablePasteRules: false,
      editorProps: {
        attributes: { class: 'update-body', role: 'textbox', 'aria-label': 'Текст статьи', 'aria-multiline': 'true' },
        handlePaste: (view, event) => handleFiles(event.clipboardData),
        handleDrop: (view, event) => handleFiles(event.dataTransfer, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos),
        handleKeyDown(view, event) {
          if ((event.ctrlKey || event.metaKey) && event.code === 'KeyK') {
            editValue('link');
            return true;
          }
          if (editor.isActive('table') && event.key === 'Enter') {
            if (!editor.commands.goToNextCell()) editor.chain().addRowAfter().goToNextCell().run();
            return true;
          }
          return false;
        }
      },
      onTransaction: refresh,
      onUpdate: ({ editor: current }) => {
        if (current !== editor) return;
        value = original.eq(editor.state.doc) ? source : editor.getMarkdown().trim();
        changed();
      }
    });
    original = editor.state.doc;
    refresh();
  }

  function insertMedia(src, video = false, alt = '') {
    if (!validMedia(src)) return showError('Неверная ссылка на файл.');
    if (editor.isActive('table')) return showError('Выберите строку вне таблицы для вставки файла.');
    editor.chain().focus().insertContent({
      type: video ? 'video' : 'image',
      attrs: { src, alt: alt || (video ? 'Видео' : '') }
    }).scrollIntoView().run();
  }

  new ResizeObserver(refresh).observe(mount);
  return {
    load, refresh, insertMedia,
    get value() { return value; },
    focus: () => editor.commands.focus(),
    lock: busy => editor?.setEditable(!busy, false)
  };
};
