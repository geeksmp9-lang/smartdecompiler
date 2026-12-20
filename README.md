# Smart Decompiler

Open a Java .jar or .class in your browser. Search for a class, select it, then toggle Smart Names to compare inferred variable names with Vineflower output. Hover over an inferred name to see the evidence. The Tidebreaker menu includes three difficulty levels and the original source.

The React interface sends the archive to a local module worker. Vineflower 1.12 runs via @run-slicer/vf using WebAssembly with JSPI where supported, with JavaScript fallback. The engine label shows the selected runtime. No upload service is involved. JARs are indexed directly from disk. The worker reads selected classes, nested classes and dependencies on demand. Each decompilation is limited to 128 MiB of class data and 16 MiB per class. Multi-release overrides are skipped.

## Build

Use Node 24 or newer. Run `npm ci`, then `npm run build` and `npm run preview`. The static site is in dist/. Serve through HTTP with the application/wasm MIME type.

For GitHub Pages choose **GitHub Actions** under Settings → Pages, then run **Publish Smart Decompiler** from Actions. The workflow also builds on pushes to main. Private repositories require a plan with Pages support. Check the site's visibility before publishing.

Third-party license notices are bundled in licenses.txt.