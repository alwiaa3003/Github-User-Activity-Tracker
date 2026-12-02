export function setUrlQuietly(url: string): void {
  window.history.replaceState(null, "", url);
}
