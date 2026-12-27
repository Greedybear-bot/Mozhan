import {codeNode,codeKey} from './inline-code.js';
import { enableImages, pictureTransfer, isLocalImage } from './local-images.js';
import { Editor, StarterKit, Image, TableKit, Placeholder, SyntaxBlock } from './editor-vendor.js';

const $ = (id) => document.getElementById(id);
const edits = {
  bold: 'toggleBold', italic: 'toggleItalic', strike: 'toggleStrike', code: 'toggleCode',
  bulletList: 'toggleBulletList', orderedList: 'toggleOrderedList', blockquote: 'toggleBlockquote', codeBlock: 'toggleCodeBlock',
  horizontalRule: 'setHorizontalRule', undo: 'undo', redo: 'redo',
  addRowAfter: 'addRowAfter', addColumnAfter: 'addColumnAfter', deleteRow: 'deleteRow', deleteColumn: 'deleteColumn', deleteTable: 'deleteTable',
};
const toggles = new Set(['bold', 'italic', 'strike', 'code', 'bulletList', 'orderedList', 'blockquote', 'codeBlock']);

export function safeEditorLink(value, image = false) {
  if (image && isLocalImage(value)) return value;
  if (!image && /^#[^\s]*$/.test(value.trim())) return value.trim();
  try {
    const u = new URL(value.trim());
    if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password || u.port || !u.hostname.includes('.')
      || /(^|\.)(?:localhost|local|internal|test|invalid|onion|lan|home\.arpa)$/iu.test(u.hostname) || /^[\d.]+$/.test(u.hostname)) return '';
    return u.href;
  } catch { return ''; }
}

function cleanPaste(value) {
  const doc = new DOMParser().parseFromString(value, 'text/html');
  doc.querySelectorAll('script,style,template,object,iframe,embed,video,audio,svg,link,form,input,meta,base').forEach((el) => el.remove());
  doc.querySelectorAll('a,img').forEach((el) => {
    const image = el.tagName === 'IMG';
    const attr = image ? 'src' : 'href';
    const url = safeEditorLink(el.getAttribute(attr) || '', image);
    if (url) el.setAttribute(attr, url);
    else if (image) el.replaceWith(doc.createTextNode(el.getAttribute('alt') || ''));
    else el.replaceWith(...el.childNodes);
  });
  return doc.body.innerHTML;
}

export function createRichEditor({ onUpdate, onDialog, onToast }) {
  // The article title occupies H1 in the exported Markdown.
  const bodyHeadings = new Map([['F1', 2], ['F2', 3], ['F3', 4]]);
  function toggleBold() {
    if (!editor.commands.toggleBold()) onToast('当前位置不支持加粗');
  }

  const editor = new Editor({
    element: $('rich-editor'),
    injectCSS: false,
    content: '<p></p>',
    extensions: [
      SyntaxBlock.extend({
        addNodeView(){return codeNode}
      }),
      StarterKit.configure({
        codeBlock: false,
        heading: { levels: [1, 2, 3, 4, 5, 6] },
        link: { openOnClick: false, autolink: true, linkOnPaste: true, isAllowedUri: (url) => Boolean(safeEditorLink(url)) },
      }),
      Image.configure({ inline: false, allowBase64: false, HTMLAttributes: { referrerpolicy: 'no-referrer', loading: 'lazy' } }),
      TableKit.configure({ table: { resizable: false, renderWrapper: true } }),
      Placeholder.configure({ placeholder: '从你想告诉读者的第一句话开始…' }),
    ],
    editorProps: {
      attributes: { class: 'rich-editable article', role: 'textbox', 'aria-label': '文章正文', 'aria-multiline': 'true', lang: 'zh-CN', spellcheck: 'false' },
      transformPastedHTML: cleanPaste,
      handleDOMEvents: {
        keydown(view, event) {
          if(codeKey(view,event,editor))return true;
          if (event.defaultPrevented || view.composing || event.isComposing || event.keyCode === 229 ||
              !event.ctrlKey || event.shiftKey || event.metaKey) return false;
          if (!event.altKey && event.key.toLowerCase() === 'a') {
            const { $from, $to } = view.state.selection;
            for (let d = $from.sharedDepth($to.pos); d > 0; d--) {
              const node = $from.node(d);
              if (!['codeBlock', 'blockquote'].includes(node.type.name)) continue;
              event.preventDefault();
              let from = $from.start(d), to = $from.end(d);
              // Quote boundaries are between blocks. Find valid text positions inside.
              if (!node.isTextblock) {
                let first, last;
                node.descendants((child, pos) => {
                  if (!child.isTextblock) return;
                  first ??= from + pos + 1;
                  last = from + pos + 1 + child.content.size;
                  return false;
                });
                if (first === undefined) return true;
                from = first;
                to = last;
              }
              editor.commands.setTextSelection({ from, to });
              return true;
            }
          }
          const b = event.key.toLowerCase() === 'b';
          // Suppress StarterKit's original Ctrl+B binding.
          if (!event.altKey) {
            if (b) event.preventDefault();
            return b;
          }
          const level = bodyHeadings.get(event.key);
          const boldKey = b || event.key === 'F4' || event.key === 'Fn' || event.code === 'Fn';
          if (!level && !boldKey) return false;
          event.preventDefault();
          if (event.repeat) return true;
          if (boldKey) toggleBold();
          else if (editor.isActive('codeBlock') || !editor.commands.toggleHeading({ level })) {
            onToast('请在正文段落中设置标题');
          }
          return true;
        },
      },
      handlePaste(view, event) {
        const transfer = pictureTransfer(event.clipboardData);
        if (!transfer) return false;
        if (view.state.selection.$from.parent.type.name === 'codeBlock') { onToast('请将图片粘贴到代码块外的正文中'); return true; }
        editor.addPictures(transfer);
        return true;
      },
      handleDrop(view, event, _slice, moved) {
        if (moved || !event.dataTransfer?.files.length) return false;
        const transfer = pictureTransfer(event.dataTransfer);
        if (!transfer) return false;
        const hit = view.posAtCoords({ left: event.clientX, top: event.clientY });
        editor.addPictures(transfer, hit?.pos);
        return true;
      },
    },
    onUpdate({ editor: current }) { onUpdate(current); sync(); },
    onSelectionUpdate: sync,
    onTransaction: () => queueMicrotask(sync),
  });
  enableImages(editor, cleanPaste, onToast);
  const toolbar = $('editor-toolbar');
  const tableTools = $('table-tools');
  const selector = $('paragraph-type');

  function sync() {
    if (!toolbar || editor.isDestroyed) return;
    for (const button of toolbar.querySelectorAll('[data-edit]')) {
      const cmd = button.dataset.edit;
      if (toggles.has(cmd) || cmd === 'link') button.setAttribute('aria-pressed', String(editor.isActive(cmd)));
      if (cmd === 'undo' || cmd === 'redo') button.disabled = !editor.can()[cmd]();
    }
    selector.value = ['2', '3', '4'].map((n) => `h${n}`).find((key) => editor.isActive('heading', { level: Number(key[1]) })) || 'p';
    tableTools.hidden = !editor.isActive('table');
  }

  const applyUrl = (image) => {
    const current = image ? '' : editor.getAttributes('link').href || '';
    const selection = editor.state.selection;
    onDialog({ type: image ? 'image' : 'link', url: current, hasSelection: selection.from !== selection.to, onSave(value, alt) {
      const url = safeEditorLink(value, image);
      if (value.trim() && !url) return '请输入完整的公开图片或文章地址。';
      const cmd = editor.chain().focus().setTextSelection({ from: selection.from, to: selection.to });
      if (image && url) cmd.setImage({ src: url, alt }).run();
      else if (!image && !value.trim() && current) cmd.extendMarkRange('link').unsetLink().run();
      else if (!image && url && (selection.from !== selection.to || current)) cmd.extendMarkRange('link').setLink({ href: url }).run();
      else if (!image && url) cmd.insertContent({ type: 'text', text: alt || url, marks: [{ type: 'link', attrs: { href: url } }] }).run();
      else return '先填写要插入的图片链接。';
      return '';
    } });
  };
  for (const location of [toolbar, tableTools]) {
    location.addEventListener('mousedown', (event) => { if (event.target.closest('button')) event.preventDefault(); });
    location.addEventListener('click', (event) => {
      const key = event.target.closest('[data-edit]')?.dataset.edit;
      if (!key) return;
      if (key === 'link' || key === 'image') return applyUrl(key === 'image');
      if (key === 'table') { editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); return; }
      if (edits[key]) editor.chain().focus()[edits[key]]().run();
    });
  }
  selector.addEventListener('change', () => {
    const chain = editor.chain().focus();
    if (selector.value === 'p') chain.setParagraph().run();
    else chain.setHeading({ level: Number(selector.value[1]) }).run();
    sync();
  });
  requestAnimationFrame(sync);
  return editor;
}
