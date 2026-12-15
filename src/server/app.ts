import { Hono } from "hono";
import { HttpError, type AppEnv } from "./types";
import { LOGO_SVG, notFoundPage } from "./lib/pages";
import auth from "./routes/auth";
import api from "./routes/api";
import { handleRedirect } from "./routes/redirect";

const app = new Hono<AppEnv>();
app.onError((error, c) => {
  if (error instanceof HttpError) return c.json({ error: error.message }, error.status);
  console.error(error);
  return c.json({ error: "Something went wrong" }, 500);
});

app.use("/_/*", async (c, next) => {
  if (c.env.ADMIN_HOST && new URL(c.req.url).hostname !== c.env.ADMIN_HOST) return notFoundPage();
  c.header("X-Frame-Options", "DENY");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  c.header("Cache-Control", "no-store");
  await next();
});
app.use("/_/api/*", async (c, next) => {
  // Custom headers require a successful preflight for cross-origin browser writes.
  if (!["GET", "HEAD"].includes(c.req.method) && !c.req.header("authorization") && c.req.header("x-pop") !== "1") {
    return c.json({ error: "Missing X-Pop header" }, 403);
  }
  await next();
});
app.route("/_/api/auth", auth);
app.route("/_/api", api);
app.all("/_/api/*", (c) => c.json({ error: "Not found" }, 404));
app.get("/_", (c) => c.redirect("/_/", 301));
app.get("/_/*", async (c) => {
  const asset = c.req.path.slice(3);
  // Only flat build assets are public. All dashboard routes share one HTML entry point.
  if (/^[a-zA-Z0-9_.-]+\.(js|css|woff2?|svg|png)$/.test(asset)) {
    const file = Bun.file(`dist/${asset}`);
    if (!(await file.exists())) return c.notFound();
    return new Response(file, { headers: { "content-type": file.type } });
  }
  return new Response(Bun.file("dist/index.html"), { headers: { "content-type": "text/html; charset=utf-8" } });
});
app.get("/robots.txt", (c) => c.text("User-agent: *\nDisallow: /_/\n"));
app.get("/favicon.ico", () => new Response(LOGO_SVG, { headers: { "content-type": "image/svg+xml" } }));
app.on(["GET", "POST"], "*", handleRedirect);

export default app;
