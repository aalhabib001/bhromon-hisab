import { type Journal, JournalError, type JournalErrorCode } from './journal';
import { readJournal } from './parse';

export type ParseReply = { journal: Journal } | { error: JournalErrorCode };

async function parse(files: File[]): Promise<ParseReply> {
  try {
    const exports_ = [];
    for (const file of files) exports_.push(JSON.parse(await file.text()));
    return { journal: readJournal(exports_) };
  } catch (e) {
    if (e instanceof JournalError) return { error: e.code };
    if (e instanceof SyntaxError) return { error: 'notJson' };
    throw e;
  }
}

// An unexpected failure is rethrown outside the promise so the page's worker.onerror sees it.
addEventListener('message', (e: MessageEvent<File[]>) => {
  parse(e.data).then(postMessage, (error) => setTimeout(() => { throw error; }));
});
