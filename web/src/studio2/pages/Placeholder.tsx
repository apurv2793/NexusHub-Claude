import { Top } from '../frame';

// Honest stand-in until the page's own plan lands: it says what is coming, never fakes data.
export function Placeholder({ title, status }: { title: string; status: string }) {
  return (
    <>
      <Top><b>{title}</b></Top>
      <div className="body" style={{ padding: '18px 22px', alignContent: 'start' }}>
        <div><h1>{title}</h1><p className="dim">{status}</p></div>
      </div>
    </>
  );
}
