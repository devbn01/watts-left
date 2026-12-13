import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Zoho PageSense, for visit counts: its scripts, and the servers that collect page views. Its session-recording
// server is left out on purpose, so recordings can't be sent even if one is switched on in PageSense.
const PAGESENSE = {
  script: 'https://cdn.pagesense.io https://locationapi.cdn.pagesense.io https://static.zohocdn.com',
  collect: 'https://pagesense-collect.zoho.com https://pagesense-hb-collect.zoho.com https://pagesense.zoho.com',
};

// /pagesense.js loads the PageSense project named by PAGESENSE_SCRIPT (its full https://cdn.pagesense.io/js/... URL),
// set in the host's environment rather than in the code. Without it, or on localhost, the file does nothing.
// Zoho's snippet also hides the page until its script arrives (for A/B tests); that part is left out so a slow
// CDN never blanks the app.
function pagesenseFile(): string {
  const src = process.env.PAGESENSE_SCRIPT?.trim() ?? '';
  if (!src) return '// Visit counting is off: PAGESENSE_SCRIPT is not set.\n';
  if (!/^https:\/\/cdn\.pagesense\.io\/js\/[\w-]+\/[\w-]+\.js$/.test(src)) {
    throw new Error('PAGESENSE_SCRIPT must be a https://cdn.pagesense.io/js/<org>/<id>.js URL.');
  }
  return `// Visit counts, with Zoho PageSense. Not loaded on local copies.
if (!/^(localhost|127\\.0\\.0\\.1|\\[::1\\])$/.test(location.hostname)) {
  window._ps_conf = { version: '1.0' };
  var ps = document.createElement('script');
  ps.async = true;
  ps.src = ${JSON.stringify(src)};
  document.head.appendChild(ps);
}
`;
}

const pagesense: Plugin = {
  name: 'pagesense',
  configureServer(server) {
    server.middlewares.use('/pagesense.js', (_req, res) => {
      res.setHeader('Content-Type', 'text/javascript');
      res.end('// Visit counting is off on local copies.\n');
    });
  },
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'pagesense.js', source: pagesenseFile() });
  },
};

// Applied to production builds only: the dev server needs inline scripts for hot reload.
const contentSecurityPolicy: Plugin = {
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace(
      '<head>',
      `<head>\n    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' ${PAGESENSE.script}; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: ${PAGESENSE.collect}; connect-src 'self' ${PAGESENSE.collect}; base-uri 'none'; form-action 'self'">`,
    ),
};

export default defineConfig({
  plugins: [react(), contentSecurityPolicy, pagesense],
});
