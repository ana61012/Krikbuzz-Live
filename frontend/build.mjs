import { build, context } from "esbuild";
const watching = process.argv.includes("--watch");
const config = {
  entryPoints: ["src/main.jsx"],
  bundle: true,
  jsx: "automatic",
  target: "es2022",
  outfile: "../web/app.js",
  minify: !watching,
  legalComments: "inline",
  define: {
    "process.env.NODE_ENV": JSON.stringify(
      watching ? "development" : "production",
    ),
  },
  banner: {
    js: "/* Krikbuzz Live | React | generated from frontend/src/main.jsx */",
  },
  logLevel: "info",
};
if (watching) {
  const ctx = await context(config);
  await ctx.watch();
  console.log("Watching JSX. Refresh the FastAPI page to see changes.");
} else await build(config);
