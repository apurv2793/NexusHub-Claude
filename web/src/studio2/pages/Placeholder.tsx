// Honest stand-in until the page's own plan lands: it says what is coming, never fakes data.
export function Placeholder({ title, status }: { title: string; status: string }) {
  return (
    <section>
      <h1>{title}</h1>
      <p className="s2-status">{status}</p>
    </section>
  );
}
