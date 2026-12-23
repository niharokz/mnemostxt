// Builds the CodeMirror setup for one document. Each open tab keeps its own
// EditorState (undo history, folds, bookmarks); the one EditorView swaps between
// them. Settings live in compartments so a change reconfigures in place.
import { Compartment, EditorState } from '@codemirror/state';
import {
  EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, dropCursor,
  rectangularSelection, crosshairCursor, highlightSpecialChars, highlightWhitespace, highlightTrailingWhitespace,
} from '@codemirror/view';
import { history, historyKeymap, standardKeymap, indentWithTab } from '@codemirror/commands';
import { indentOnInput, indentUnit, bracketMatching, foldGutter, foldKeymap, codeFolding } from '@codemirror/language';
import { search, highlightSelectionMatches } from '@codemirror/search';
import { autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { showMinimap } from '@replit/codemirror-minimap';
import { vim } from '@replit/codemirror-vim';
import { editorTheme } from './theme.js';
import { bookmarkGutter } from './bookmarks.js';
import { wikiOrWord } from './wikilinks.js';

const C = {
  language: new Compartment(),
  wrap: new Compartment(),
  numbers: new Compartment(),
  minimap: new Compartment(),
  indent: new Compartment(),
  readOnly: new Compartment(),
  whitespace: new Compartment(),
  activeLine: new Compartment(),
  brackets: new Compartment(),
  spell: new Compartment(),
  vim: new Compartment(),
  heavy: new Compartment(),
};

// The view's update hook; set once by the app (all states share it).
let onUpdate = () => {};
export const setUpdateHandler = (fn) => { onUpdate = fn; };
// Pasting an image (markdown notes): the app saves it and links it.
let onPasteImage = null;
export const setPasteImageHandler = (fn) => { onPasteImage = fn; };
const pasteImages = EditorView.domEventHandlers({
  paste(e, view) {
    const file = [...(e.clipboardData?.items || [])].find((i) => i.kind === 'file' && i.type.startsWith('image/'))?.getAsFile();
    if (!file || !onPasteImage || view.state.readOnly) return false;
    e.preventDefault();
    onPasteImage(view, file);
    return true;
  },
});

const minimapExt = showMinimap.compute(['doc'], () => ({
  create: () => ({ dom: document.createElement('div') }),
  displayText: 'blocks',
  showOverlay: 'always',
}));

// made once: a reconfigure with the same values keeps folds and vim's state
const VIM = vim({ status: false });
const HEAVY = [foldGutter({ openText: '▾', closedText: '▸' }), codeFolding(), bracketMatching(), highlightSelectionMatches()];

function parts(s, doc) {
  const big = !!doc.big; // large files: nothing that walks the whole text
  return {
    wrap: s.wordWrap && !big ? EditorView.lineWrapping : [],
    numbers: s.lineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : [],
    minimap: s.minimap && !doc.mobile && !big ? minimapExt : [],
    indent: [EditorState.tabSize.of(s.tabSize), indentUnit.of(s.indentWithTabs ? '\t' : ' '.repeat(s.tabSize))],
    readOnly: [EditorState.readOnly.of(!!doc.readOnly), EditorView.editable.of(!doc.readOnly)],
    whitespace: s.showWhitespace && !big ? [highlightWhitespace(), highlightTrailingWhitespace()] : [],
    activeLine: s.highlightActiveLine ? highlightActiveLine() : [],
    brackets: s.autoCloseBrackets ? [closeBrackets(), keymap.of(closeBracketsKeymap)] : [],
    // the web view's own spell checker (Preferences → Editor)
    // phones: the keyboard's own suggestions, autocorrect and swipe typing (Preferences)
    spell: doc.mobile && s.phoneKeyboard && !big
      ? EditorView.contentAttributes.of({ spellcheck: 'true', autocapitalize: 'sentences', autocorrect: 'on', inputmode: 'text' })
      : EditorView.contentAttributes.of({ spellcheck: s.spellcheck && !big ? 'true' : 'false', autocapitalize: 'off', autocorrect: s.spellcheck && !big ? 'on' : 'off' }),
    // vim key bindings (Preferences → Editor → Vim; the status bar toggles it)
    vim: s.vim ? VIM : [],
    heavy: big ? [] : HEAVY,
  };
}

export function createState(text, s, doc, language) {
  const p = parts(s, doc);
  return EditorState.create({
    doc: text,
    extensions: [
      C.vim.of(p.vim), // first, so its keys come before the others
      C.language.of(language || []),
      C.wrap.of(p.wrap),
      C.numbers.of(p.numbers),
      C.minimap.of(p.minimap),
      C.indent.of(p.indent),
      C.readOnly.of(p.readOnly),
      C.whitespace.of(p.whitespace),
      C.activeLine.of(p.activeLine),
      C.brackets.of(p.brackets),
      C.spell.of(p.spell),
      bookmarkGutter,
      C.heavy.of(p.heavy),
      highlightSpecialChars(),
      history(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      rectangularSelection(), // Alt+drag: column selection, like Notepad++
      crosshairCursor(),
      search({ top: true }),
      pasteImages,
      autocompletion({ activateOnTyping: false, override: null }),
      EditorState.languageData.of(() => [{ autocomplete: wikiOrWord }]), // [[notes]], else any word
      // Only plain editing keys here; every Notepad++ shortcut is in editor/keymap.js.
      keymap.of([indentWithTab, ...completionKeymap, ...foldKeymap.filter((k) => !/Mod-Alt|Ctrl-Shift/.test(k.key || '')), ...historyKeymap, ...standardKeymap]),
      editorTheme,
      EditorView.updateListener.of((u) => onUpdate(u)),
    ],
  });
}

// Effects that bring a state in line with the current settings.
export function reconfigure(s, doc) {
  const p = parts(s, doc);
  return Object.keys(p).map((k) => C[k].reconfigure(p[k]));
}

export const setLanguage = (support) => C.language.reconfigure(support || []);
