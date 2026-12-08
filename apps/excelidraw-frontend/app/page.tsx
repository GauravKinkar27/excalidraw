import Link from "next/link";
import { BoardPreview } from "@/components/BoardPreview";
import { Wordmark } from "@/components/Wordmark";

const linkBase =
  "inline-flex h-12 items-center justify-center rounded-lg px-6 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const features = [
  {
    title: "Rooms",
    body: "Create a room, send its name to a teammate, and you are on the same canvas.",
  },
  {
    title: "Live drawing",
    body: "Pencil strokes, rectangles and circles show up on everyone's screen as soon as they are drawn.",
  },
  {
    title: "Pan and zoom",
    body: "The canvas has no edges. Drag with the hand tool or the space bar, and zoom with Ctrl and scroll.",
  },
];

export default function Home() {
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-6 sm:px-6 lg:px-8">
        <Wordmark />
        <nav className="flex items-center gap-2 text-sm">
          <Link
            href="/signin"
            className="rounded-lg px-3 py-2 text-foreground/80 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Sign in
          </Link>
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-12 sm:px-6 lg:grid-cols-2 lg:px-8 lg:py-20">
          <div>
            <h1 className="font-display text-6xl font-bold leading-[0.95] sm:text-7xl">
              Sketch ideas together on one shared board
            </h1>
            <p className="mt-6 max-w-prose text-lg text-muted-foreground">
              A whiteboard for quick diagrams and rough drawings. Make a room, share its name, and draw at the same time.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/signup" className={`${linkBase} bg-primary text-primary-foreground hover:opacity-90`}>
                Create an account
              </Link>
              <Link href="/signin" className={`${linkBase} border border-border text-foreground hover:bg-accent`}>
                Sign in
              </Link>
            </div>
          </div>

          <BoardPreview />
        </section>

        <section className="border-t border-border">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 md:grid-cols-3 lg:px-8">
            {features.map((f) => (
              <div key={f.title}>
                <h2 className="font-display text-3xl font-bold">{f.title}</h2>
                <p className="mt-2 max-w-prose text-muted-foreground">{f.body}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto max-w-6xl px-4 py-8 text-sm text-muted-foreground sm:px-6 lg:px-8">
          Excalidraw Clone, a learning project.
        </div>
      </footer>
    </div>
  );
}
