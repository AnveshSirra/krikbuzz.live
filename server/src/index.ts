import { createApp } from "./app.js";
import { assertRuntimeConfig } from "./config/env.js";

assertRuntimeConfig();
const port = Number(process.env.PORT ?? 3001);

if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error("PORT must be an integer between 1 and 65535.");
}

const app = createApp();

app.listen(port, () => {
  console.log(`Krikbuzz Live API listening on port ${port}`);
});
