// Updates the address bar without asking Next.js to re-render the page.
//
// router.replace() would re-run the page's server component, which hands the
// client component new props and makes it reload data from the server. While
// a chat answer is streaming, that reload wiped the half-finished answer off
// the screen. Next.js keeps its router in sync with history.replaceState.
export function setUrlQuietly(url: string): void {
  window.history.replaceState(null, "", url);
}
