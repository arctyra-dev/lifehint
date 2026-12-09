import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import next from "next";
import { localCertificate } from "./certificates";

export async function startPreviewWeb(port = 3008) {
  const hostname = "localhost";
  const certificate = localCertificate();
  const server = createServer({ key: readFileSync(certificate.key), cert: readFileSync(certificate.cert) });
  const app = next({ dev: false, hostname, port, httpServer: server });
  await app.prepare();
  const handle = app.getRequestHandler();

  server.on("request", (request, response) => {
    void handle(request, response).catch(() => {
      if (response.headersSent) response.destroy();
      else {
        response.statusCode = 500;
        response.end("LifeHint could not handle the request.");
      }
    });
  });

  await new Promise<void>((ready, reject) => {
    server.once("error", reject);
    server.listen(port, hostname, () => {
      server.off("error", reject);
      ready();
    });
  });
  console.info(`Local preview ready at https://${hostname}:${port}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startPreviewWeb().catch(() => {
    console.error("LifeHint preview could not start. Run pnpm build first and make sure port 3008 is free.");
    process.exitCode = 1;
  });
}
