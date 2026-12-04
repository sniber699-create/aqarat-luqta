const fs = require('node:fs');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '../..');
const outputRoot = path.join(__dirname, '.runtime-site');
const productionUrl = 'https://lslcprusixcatigmaoza.supabase.co';
const productionSiteUrl = 'https://aqarat-luqta.sniber699.workers.dev';
const testSiteUrl = 'http://127.0.0.1:4173';
const productionKey = 'sb_publishable_K854-N0CQ_JGe8xdnxhxMw_lSn-9gyI';
const testUrl = process.env.SUPABASE_TEST_URL;
const testKey = process.env.SUPABASE_TEST_PUBLISHABLE_KEY;

if (testUrl !== 'https://aapduimdllxsqgohmnad.supabase.co') {
  throw new Error('Refusing to prepare a site unless the exact isolated Supabase test URL is supplied.');
}
if (!testKey || !testKey.startsWith('sb_publishable_')) {
  throw new Error('A Supabase publishable key for the isolated test project is required.');
}

const excluded = new Set(['.git', '.github', 'docs', 'supabase', 'qa', 'node_modules', '.wrangler']);
const textExtensions = new Set(['.html', '.js', '.json', '.css', '.webmanifest', '.txt', '.svg']);
fs.rmSync(outputRoot, { recursive: true, force: true });
fs.mkdirSync(outputRoot, { recursive: true });

function copyTree(source, destination, isRoot = false) {
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (isRoot && excluded.has(entry.name)) continue;
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    if (entry.isDirectory()) {
      fs.mkdirSync(to, { recursive: true });
      copyTree(from, to, false);
    } else if (entry.isFile()) {
      fs.copyFileSync(from, to);
    }
  }
}
copyTree(repoRoot, outputRoot, true);

// Exercise the current integration branch UI copied from the repository root.
const integrationIndex = path.join(repoRoot, 'index.html');
const preparedIndex = path.join(outputRoot, 'index.html');
if (!fs.existsSync(integrationIndex) || !fs.existsSync(preparedIndex)) {
  throw new Error('The integration branch index.html is missing; refusing to test a stale UI candidate.');
}

let urlReplacements = 0;
let keyReplacements = 0;
let siteUrlReplacements = 0;
function rewriteTree(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      rewriteTree(file);
      continue;
    }
    if (!textExtensions.has(path.extname(entry.name).toLowerCase())) continue;
    let content = fs.readFileSync(file, 'utf8');
    const relativePath = path.relative(outputRoot, file).split(path.sep).join('/');
    if (relativePath === 'admin/index.html') {
      content = content.replace('href="/manifest.webmanifest"', 'href="/admin/manifest.webmanifest"');
      content = content.replace(
        'navigator.serviceWorker.register("/admin-sw.js")',
        'navigator.serviceWorker.register("/admin/admin-sw.js",{scope:"/admin/"})',
      );
    }
    if (relativePath === 'admin/manifest.webmanifest') {
      content = content.replace('"id": "/"', '"id": "/admin/"');
      content = content.replace('"start_url": "/"', '"start_url": "/admin/"');
      content = content.replace('"scope": "/"', '"scope": "/admin/"');
    }
    if (content.includes(productionUrl)) {
      urlReplacements += content.split(productionUrl).length - 1;
      content = content.split(productionUrl).join(testUrl);
    }
    if (content.includes(productionSiteUrl)) {
      siteUrlReplacements += content.split(productionSiteUrl).length - 1;
      content = content.split(productionSiteUrl).join(testSiteUrl);
    }
    if (content.includes(productionKey)) {
      keyReplacements += content.split(productionKey).length - 1;
      content = content.split(productionKey).join(testKey);
    }
    fs.writeFileSync(file, content);
  }
}
rewriteTree(outputRoot);

if (urlReplacements < 1 || keyReplacements < 1) {
  throw new Error(`Expected production Supabase settings were not found (URL replacements: ${urlReplacements}, key replacements: ${keyReplacements}).`);
}

function verifyTree(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      verifyTree(file);
      continue;
    }
    if (!textExtensions.has(path.extname(entry.name).toLowerCase())) continue;
    const content = fs.readFileSync(file, 'utf8');
    if (content.includes('lslcprusixcatigmaoza') || content.includes(productionKey) || content.includes(productionSiteUrl)) {
      throw new Error(`Production Supabase reference remains in isolated test file: ${path.relative(outputRoot, file)}`);
    }
    if (content.includes('aapduimdllxsqgohmnad') && !content.includes(testUrl)) {
      throw new Error(`Unexpected test project reference in: ${path.relative(outputRoot, file)}`);
    }
  }
}
verifyTree(outputRoot);
console.log(`Prepared isolated local test site. Replaced ${urlReplacements} Supabase URLs, ${keyReplacements} publishable keys, and ${siteUrlReplacements} public-site links; production references verified absent.`);
