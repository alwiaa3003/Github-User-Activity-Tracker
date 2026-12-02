// Liveness probe used by Docker / hosting platforms (and handy for smoke tests).
export function GET() {
  return Response.json({ status: "ok", service: "github-user-activity-tracker" });
}
