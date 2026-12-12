import { serve } from "@hono/node-server";
import { app } from "./app.js";

const port = Number(process.env.APP_API_PORT ?? process.env.PORT ?? "3001");
const host = process.env.GENESIS_API_HOST ?? "127.0.0.1";

serve(
  {
    fetch: app.fetch,
    hostname: host,
    port,
  },
  (info) => {
    console.log(
      `@genesis/api foundation listening on http://${info.address}:${info.port}`,
    );
  },
);
