import './notes.css';
import NotesClient from './NotesClient';

export const metadata = { title: '아이디어 노트', robots: { index: false } };

/** 아이디어 노트 — 웹툰이 되기 전의 이야기 씨앗을 모으고, 고르고, 키워서 작업실로 넘겨요 */
export default function Notes() {
  return <NotesClient />;
}
