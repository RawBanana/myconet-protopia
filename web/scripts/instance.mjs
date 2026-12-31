// Reads this community's instance/config.jsonc and generates the files the build
// needs: web/wrangler.jsonc and web/.env.production.local (public env vars, which
// Next inlines at build time). Run automatically before every build/deploy.
//
//   node scripts/instance.mjs            generate
//   MYCONET_INSTANCE_DIR=../other node … use another instance folder
import { execSync } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const INSTANCE_DIR = resolve(WEB, process.env.MYCONET_INSTANCE_DIR ?? '../instance')

/** JSON with // and /* *\/ comments and trailing commas. */
function parseJsonc(text) {
  let out = '', inStr = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i], n = text[i + 1]
    if (inStr) {
      out += c
      if (c === '\\') out += text[++i]
      else if (c === '"') inStr = false
    } else if (c === '"') { inStr = true; out += c }
    else if (c === '/' && n === '/') { while (i < text.length && text[i] !== '\n') i++; out += '\n' }
    else if (c === '/' && n === '*') { i = text.indexOf('*/', i + 2) + 1 }
    else out += c
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'))
}

export function loadInstance() {
  const file = resolve(INSTANCE_DIR, 'config.jsonc')
  if (!existsSync(file)) {
    throw new Error(`No instance config at ${file}. Copy instance.example/ to instance/ and fill it in.`)
  }
  const cfg = parseJsonc(readFileSync(file, 'utf8'))
  const problems = []
  if (!/^[a-z0-9-]+$/.test(cfg.id ?? '')) problems.push('id: lowercase letters, numbers and dashes')
  if (!cfg.displayName) problems.push('displayName is required')
  if (!/^https:\/\/[^/]+$/.test(cfg.appUrl ?? '')) problems.push('appUrl: https://host, no trailing slash')
  if (!/^[a-z0-9-]+$/.test(cfg.cloudflare?.workerName ?? '')) problems.push('cloudflare.workerName: lowercase letters, numbers and dashes')
  if (cfg.cloudflare?.placement && !/^(aws|gcp|azure):[a-z0-9-]+$/.test(cfg.cloudflare.placement)) problems.push('cloudflare.placement: "<aws|gcp|azure>:<region>", the database\'s region (e.g. "aws:us-west-2")')
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(cfg.supabase?.url ?? '')) problems.push('supabase.url: https://<ref>.supabase.co')
  if (!cfg.supabase?.anonKey) problems.push('supabase.anonKey is required')
  const known = ['meetings', 'points', 'whatsapp', 'laundry', 'schedule', 'playbook', 'chat', 'shopping']
  for (const m of cfg.modules ?? []) if (!known.includes(m)) problems.push(`modules: unknown module "${m}" (known: ${known.join(', ')})`)
  if (cfg.timeZone) {
    try { new Intl.DateTimeFormat('en-US', { timeZone: cfg.timeZone }) } catch { problems.push(`timeZone: "${cfg.timeZone}" isn't a time zone (e.g. "America/Costa_Rica")`) }
  }
  if (cfg.knowledge?.repo && !/^[\w.-]+\/[\w.-]+$/.test(cfg.knowledge.repo)) problems.push('knowledge.repo: "owner/repo"')
  if (cfg.assistant?.secondBrain && !cfg.knowledge?.repo) problems.push('assistant.secondBrain needs knowledge.repo (the second brain)')
  const mail = cfg.meetings?.notesEmail
  if (mail) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail.from ?? '')) problems.push('meetings.notesEmail.from: an email address')
    if (!mail.smtpHost) problems.push('meetings.notesEmail.smtpHost is required (e.g. "smtp.gmail.com")')
  }
  const sr = cfg.stays
  if (sr) {
    if (sr.meetLink && !/^https:\/\//.test(sr.meetLink)) problems.push('stays.meetLink: an https:// link')
    if (sr.agreements?.url && !/^https:\/\//.test(sr.agreements.url)) problems.push('stays.agreements.url: an https:// link')
    if (sr.wise?.payMe && !/^@?[A-Za-z0-9._-]{2,40}$|^https:\/\/(www\.)?wise\.com\/pay\/(me|business)\/[A-Za-z0-9._-]{2,60}\/?([?#].*)?$/.test(String(sr.wise.payMe).trim())) problems.push('stays.wise.payMe: a Wisetag ("yourname") or a https://wise.com/pay/me/… or /pay/business/… link')
    if (sr.deposit && !(Number(sr.deposit.max) >= 0 && Number(sr.deposit.percent) >= 0 && Number(sr.deposit.percent) <= 100)) problems.push('stays.deposit: { "max": 500, "percent": 50 }')
    if (sr.dailyHour !== undefined && sr.dailyHour !== false && !(Number.isInteger(sr.dailyHour) && sr.dailyHour >= 0 && sr.dailyHour <= 23)) problems.push('stays.dailyHour: the hour of the morning jobs in the community\'s time zone, 0–23 (false = off)')
    if (sr.holdDays !== undefined && !(Number.isInteger(sr.holdDays) && sr.holdDays >= 1 && sr.holdDays <= 30)) problems.push('stays.holdDays: a whole number of days, 1–30')
    if (sr.minStay !== undefined && !(Number.isInteger(sr.minStay?.nights) && sr.minStay.nights >= 0 && sr.minStay.nights <= 365)) problems.push('stays.minStay: { "nights": 14, "refuse": false } (0 nights = no rule)')
    if (sr.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sr.email.from ?? '')) problems.push('stays.email.from: an email address')
    if (sr.teamEmail !== undefined && !((typeof sr.teamEmail === 'string' || Array.isArray(sr.teamEmail)) && teamEmails(sr).every(e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))) problems.push('stays.teamEmail: an email address, or a list of them')
    if (sr.arrivalGuide?.url && !/^https:\/\//.test(sr.arrivalGuide.url)) problems.push('stays.arrivalGuide.url: an https:// link')
    if (sr.signupEmail !== undefined && typeof sr.signupEmail !== 'boolean') problems.push('stays.signupEmail: true or false')
  }
  if (problems.length) throw new Error(`instance/config.jsonc:\n  - ${problems.join('\n  - ')}`)
  return cfg
}

/** The hour (0–23, community time) Stays' daily jobs run, or null: "stays.dailyHour", only with Stays on */
function staysDailyHour(cfg) {
  const h = cfg.stays?.requests === true ? cfg.stays.dailyHour : undefined
  return Number.isInteger(h) ? h : null
}

function wranglerConfig(cfg) {
  // Timed jobs (only Stays' daily jobs so far) need the custom entry that adds `scheduled` (web/worker.ts) and a Cron
  // Trigger. It fires hourly, as crons run on UTC; worker.ts runs each job at its own hour in the community's zone.
  // The list is always written, so turning the jobs off removes the trigger on the next deploy.
  const timed = staysDailyHour(cfg) !== null
  return {
    $schema: 'node_modules/wrangler/config-schema.json',
    main: timed ? 'worker.ts' : '.open-next/worker.js',
    triggers: { crons: timed ? ['0 * * * *'] : [] },
    name: cfg.cloudflare.workerName,
    ...(cfg.cloudflare.accountId ? { account_id: cfg.cloudflare.accountId } : {}),
    workers_dev: true,
    // Where the Worker runs: next to the database ("cloudflare.placement", e.g. "aws:us-west-2"). A page asks the database
    // several things, some only after others, so each trip counts; the reader's own trip happens once
    ...(cfg.cloudflare.placement ? { placement: { region: cfg.cloudflare.placement } } : {}),
    compatibility_date: '2026-05-11',
    compatibility_flags: ['nodejs_compat', 'global_fetch_strictly_public'],
    vars: publicEnv(cfg),
    assets: { directory: '.open-next/assets', binding: 'ASSETS' },
    // Self-reference binding; must match the worker name (https://opennext.js.org/cloudflare/caching)
    services: [{ binding: 'WORKER_SELF_REFERENCE', service: cfg.cloudflare.workerName }],
    // Image optimization (https://opennext.js.org/cloudflare/howtos/image)
    images: { binding: 'IMAGES' },
  }
}

function gitSha() {
  try { return execSync('git rev-parse HEAD', { cwd: WEB, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { return '' }
}

/** "stays.teamEmail": one address or a list, as a list (empty when unset) */
function teamEmails(sr) {
  const v = sr?.teamEmail
  return (Array.isArray(v) ? v : typeof v === 'string' ? [v] : []).map(e => String(e).trim()).filter(Boolean)
}

/** What the browser may see of the stays module's settings ("stays"; nothing secret lives there): the known keys only */
function staysPublic(sr) {
  const details = Array.isArray(sr.wise?.details) ? sr.wise.details.filter(d => d && typeof d.label === 'string').map(d => ({ label: d.label, value: String(d.value ?? '') })) : []
  return {
    meetLink: sr.meetLink ?? '',
    deposit: { max: Number(sr.deposit?.max ?? 500), percent: Number(sr.deposit?.percent ?? 50) },
    holdDays: Number(sr.holdDays ?? 3),
    minStay: { nights: Number(sr.minStay?.nights ?? 0), refuse: sr.minStay?.refuse === true },
    wise: { details, payMe: typeof sr.wise?.payMe === 'string' ? sr.wise.payMe.trim() : '' },
    turnstileSiteKey: sr.turnstileSiteKey ?? '',
    googleAnalyticsId: sr.googleAnalyticsId ?? '',
    agreements: {
      version: String(sr.agreements?.version ?? ''), url: sr.agreements?.url ?? '', title: sr.agreements?.title ?? 'Community Agreements',
      note: sr.agreements?.note ?? '', stayNote: sr.agreements?.stayNote ?? '',
    },
    food: { perDay: Number(sr.food?.perDay ?? 0), fromHours: Number(sr.food?.fromHours ?? 20), fromNights: Number(sr.food?.fromNights ?? 0), everyHours: Number(sr.food?.everyHours ?? 0), offPerMonth: Number(sr.food?.offPerMonth ?? 0), inPrice: sr.food?.inPrice === true },
    apprentice: {
      perMonth: Number(sr.apprentice?.perMonth ?? 0), url: typeof sr.apprentice?.url === 'string' ? sr.apprentice.url : '',
      // The program's own application in the booking (lib/config.ts): its facts, shown on the screen about it
      summary: typeof sr.apprentice?.summary === 'string' ? sr.apprentice.summary : '', months: Number(sr.apprentice?.months ?? 0),
      group: typeof sr.apprentice?.group === 'string' ? sr.apprentice.group : '', scholarships: sr.apprentice?.scholarships === true,
      tracks: Array.isArray(sr.apprentice?.tracks) ? sr.apprentice.tracks.filter(t => typeof t === 'string') : [],
    },
    sheetName: typeof sr.sheetName === 'string' ? sr.sheetName.slice(0, 40) : '',
    reviewUrl: sr.reviewUrl ?? '',
    arrivalGuide: { url: typeof sr.arrivalGuide?.url === 'string' ? sr.arrivalGuide.url : '', title: typeof sr.arrivalGuide?.title === 'string' ? sr.arrivalGuide.title : '' },
  }
}

function publicEnv(cfg) {
  return {
    NEXT_PUBLIC_SUPABASE_URL: cfg.supabase.url,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: cfg.supabase.anonKey,
    NEXT_PUBLIC_APP_URL: cfg.appUrl,
    NEXT_PUBLIC_COMMUNITY_NAME: cfg.displayName,
    // The iPhone and Android app (mobile/) that may open the portal's links: app/.well-known. Public by design
    ...(cfg.app?.id ? { APP_ID: cfg.app.id, APP_APPLE_TEAM: cfg.app.appleTeam ?? '', APP_ANDROID_CERTS: (cfg.app.androidCerts ?? []).join(',') } : {}),
    // One sentence that describes the community (core/lib/instance.ts › COMMUNITY_DESCRIPTION)
    NEXT_PUBLIC_COMMUNITY_DESCRIPTION: cfg.description ?? '',
    // Optional modules that are on, e.g. "meetings" (core/lib/modules.ts)
    NEXT_PUBLIC_MODULES: (cfg.modules ?? []).join(','),
    // "design" and "designReview" are no longer read: v4 with the design review is the only look (old look cleanup, 6 Dec 2026)
    // Joining is instant, in six short screens, with no steward (core/lib/instance.ts › JOIN_AT_ONCE): "1" = on
    NEXT_PUBLIC_JOIN_AT_ONCE: cfg.joinAtOnce ? '1' : '',
    // The next step shows only what's really yours (core/lib/instance.ts › NEXT_STEP_MINE): "1" = on
    NEXT_PUBLIC_NEXT_STEP_MINE: cfg.nextStepMine ? '1' : '',
    // Member tiers: who is on site and who is extended community, and who sees whom (core/lib/instance.ts › MEMBER_TIERS)
    NEXT_PUBLIC_MEMBER_TIERS: cfg.tiers ? '1' : '',
    // Who edits the Blueprint: "admins" = admins only; empty = admins and circle leads (core/lib/roles › canEditBlueprint)
    NEXT_PUBLIC_BLUEPRINT_EDITORS: cfg.blueprintEditors ?? '',
    NEXT_PUBLIC_BRAND_MARK: cfg.brandMark ?? '',
    // Our website and its pages, for tracked links (modules/growth/config.ts)
    NEXT_PUBLIC_GROWTH: cfg.growth ? JSON.stringify(cfg.growth) : '',
    // What a stay costs on top of each place's own rates: "stays": { currency, vatPercent, longStay, notes }
    // (modules/m15-bookings/lib/pricing.ts › STAY_RULES)
    NEXT_PUBLIC_STAY_RULES: cfg.stays ? JSON.stringify({ currency: cfg.stays.currency, vatPercent: cfg.stays.vatPercent, longStay: cfg.stays.longStay, notes: cfg.stays.notes, monthProRata: cfg.stays.monthProRata === true }) : '',
    // The community's time zone, for dates said in meetings ("by Friday") and task times
    COMMUNITY_TIME_ZONE: cfg.timeZone ?? 'UTC',
    // The same for the browser, so a time drawn on the server and in the browser is the same (hydration, React #418)
    NEXT_PUBLIC_COMMUNITY_TIME_ZONE: cfg.timeZone ?? 'UTC',
    // The community's second brain on GitHub (meeting notes are saved there); the token is the
    // SECOND_BRAIN_GITHUB_TOKEN secret
    ...(cfg.knowledge?.repo ? { KNOWLEDGE_REPO: cfg.knowledge.repo, KNOWLEDGE_BRANCH: cfg.knowledge.branch ?? 'main', KNOWLEDGE_MEETINGS_FOLDER: cfg.knowledge.meetingsFolder ?? 'operations/meetings', KNOWLEDGE_BOARD_FOLDER: cfg.knowledge.boardFolder ?? 'operations/board', KNOWLEDGE_REPORTS_FOLDER: cfg.knowledge.reportsFolder ?? 'operations/reports' } : {}),
    // Ask and Do read the second brain (v4.74.0): "assistant": { "secondBrain": true } + knowledge.repo + the token
    ...(cfg.assistant?.secondBrain ? { ASSISTANT_SECOND_BRAIN: 'on' } : {}),
    // Meeting notes email (needs the MEETINGS_SMTP_PASSWORD secret)
    ...(cfg.meetings?.notesEmail ? {
      MEETINGS_EMAIL_FROM: cfg.meetings.notesEmail.from,
      MEETINGS_SMTP_HOST: cfg.meetings.notesEmail.smtpHost,
      MEETINGS_SMTP_PORT: String(cfg.meetings.notesEmail.smtpPort ?? 465),
      MEETINGS_EMAIL_ALWAYS_TO: (cfg.meetings.notesEmail.alwaysTo ?? []).join(','),
    } : {}),
    // The stays module (modules/m20-stays/lib/config.ts): its public settings, only when "stays.requests" is on
    NEXT_PUBLIC_STAY_REQUESTS: cfg.stays?.requests === true ? JSON.stringify(staysPublic(cfg.stays)) : '',
    // Its emails (server only; the password is the STAYS_SMTP_PASSWORD secret)
    ...(cfg.stays?.requests === true && cfg.stays.email ? {
      STAYS_EMAIL_FROM: cfg.stays.email.from, STAYS_SMTP_HOST: cfg.stays.email.smtpHost ?? 'smtp.gmail.com', STAYS_SMTP_PORT: String(cfg.stays.email.smtpPort ?? 465),
    } : {}),
    // Where the team's emails go (lib/mail.ts › teamEmails), comma-separated; empty = every admin and the hospitality lead(s)
    ...(cfg.stays?.requests === true ? { STAYS_TEAM_EMAIL: teamEmails(cfg.stays).join(',') } : {}),
    // The team hears when someone makes an account (modules/m20-stays/lib/signup-notice.ts): "1" = on
    STAYS_SIGNUP_EMAIL: cfg.stays?.requests === true && cfg.stays.signupEmail === true ? '1' : '',
    // The hour Stays' daily jobs run in the community's time zone (web/worker.ts; the key: STAYS_DAILY_SECRET)
    ...(staysDailyHour(cfg) !== null ? { STAYS_DAILY_HOUR: String(staysDailyHour(cfg)) } : {}),
    // Admin › Inbox's email (modules/inbox/email.ts): "inbox": { "email", "smtpHost", "smtpPort", "smtpUser" }. Mail
    // reaches it from Resend's webhook (secrets RESEND_API_KEY, RESEND_WEBHOOK_SECRET); replies go out by SMTP as
    // that address (secret INBOX_SMTP_PASSWORD). No "inbox.email": the inbox shows WhatsApp and bookings only
    ...(cfg.inbox?.email ? {
      INBOX_EMAIL: cfg.inbox.email.toLowerCase(), INBOX_SMTP_HOST: cfg.inbox.smtpHost ?? 'smtp.gmail.com', INBOX_SMTP_PORT: String(cfg.inbox.smtpPort ?? 465),
      INBOX_SMTP_USER: (cfg.inbox.smtpUser ?? cfg.inbox.email).toLowerCase(), INBOX_NAME: cfg.inbox.name ?? '',
    } : {}),
    // Admin › Inbox's Instagram DMs (modules/inbox/instagram.ts): "inbox": { "instagram": { "leads": true } }. Meta calls
    // /api/instagram/webhook (secrets INSTAGRAM_APP_SECRET, INSTAGRAM_VERIFY_TOKEN); replies use INSTAGRAM_ACCESS_TOKEN.
    // "leads": someone new who writes becomes a lead (a stay at stage 'lead')
    ...(cfg.inbox?.instagram ? { INSTAGRAM_ON: '1', INSTAGRAM_AUTO_LEAD: cfg.inbox.instagram.leads === false ? '' : '1' } : {}),
    // The commit this build came from: /api/version reports it, and the deploy check compares it
    NEXT_PUBLIC_GIT_SHA: gitSha(),
    // The community hosts people on site: Edit profile asks what brings you, daily work, experience, ideas, diet
    // and allergies, and "Keep me posted" (core/lib/instance.ts › HOSTING_QUESTIONS): "1" = on
    NEXT_PUBLIC_HOSTING_QUESTIONS: cfg.hostingQuestions ? '1' : '',
    // Who sees each section of a profile, chosen per section (core/lib/instance.ts › SECTION_VISIBILITY): "1" = on
    NEXT_PUBLIC_SECTION_VISIBILITY: cfg.sectionVisibility ? '1' : '',
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let cfg
  try { cfg = loadInstance() } catch (e) { console.error(`\n✖ ${e.message}\n`); process.exit(1) }
  const banner = `// GENERATED from instance/config.jsonc by scripts/instance.mjs — don't edit.\n`
  writeFileSync(resolve(WEB, 'wrangler.jsonc'), banner + JSON.stringify(wranglerConfig(cfg), null, 2) + '\n')
  writeFileSync(
    resolve(WEB, '.env.production.local'),
    `# GENERATED from instance/config.jsonc by scripts/instance.mjs — don't edit.\n` +
      Object.entries(publicEnv(cfg)).map(([k, v]) => `${k}=${v}`).join('\n') + '\n',
  )
  console.log(`MyCoNet instance: ${cfg.displayName} (${cfg.id}) → worker "${cfg.cloudflare.workerName}"`)
}
