export { Editor } from '@tiptap/core';
export { StarterKit } from '@tiptap/starter-kit';
export { Image } from '@tiptap/extension-image';
export { TableKit } from '@tiptap/extension-table';
export { Placeholder } from '@tiptap/extension-placeholder';
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight';
import { common, createLowlight } from 'lowlight';

const syntax = createLowlight(common);
const cache = new Map();
function highlightAuto(text) {
  if (cache.has(text)) return cache.get(text);
  const tree = /^\s*#\s*include\b|\bstd::|using namespace std/m.test(text)
    ? syntax.highlight('cpp', text)
    : syntax.highlightAuto(text, { subset: ['cpp','python','java','javascript','typescript','go','rust','sql','bash','xml','css','json','csharp','php'] });
  if (text.length < 16000) {
    if (cache.size >= 24) cache.delete(cache.keys().next().value);
    cache.set(text, tree);
  }
  return tree;
}
export const SyntaxBlock = CodeBlockLowlight.configure({ lowlight: { ...syntax, highlightAuto } });

export function colorPreview(code) {
  const lang = code.className.match(/language-([^\s]+)/)?.[1];
  const text = code.textContent;
  const tree = lang && syntax.registered(lang) ? syntax.highlight(lang, text) : highlightAuto(text);
  function render(node) {
    if (node.type === 'text') return document.createTextNode(node.value);
    const span = document.createElement('span');
    span.classList.add(...(node.properties?.className || []));
    span.append(...node.children.map(render));
    return span;
  }
  if (tree.children.length) code.replaceChildren(...tree.children.map(render));
}
