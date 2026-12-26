import json,html
HEIGHTS={'agent':546,'tokens':604,'cpu':462,'net':384,'battery':278}
SITE='https://devicetally.bipul.site/'; GH='https://github.com/bipul0525/DeviceTally'; RAW='https://raw.githubusercontent.com/bipul0525/devicetally/main/scripts/'
MAC=f'curl -fsSL {RAW}install-app.sh | sh'; WIN=f'irm {RAW}install-app.ps1 | iex'
BREW='brew tap bipul0525/devicetally https://github.com/bipul0525/devicetally && brew install --cask bipul0525/devicetally/devicetally'
XATTR='xattr -dr com.apple.quarantine /Applications/DeviceTally.app'
faq=[
('How do I know Claude Code really ran the tests before saying done?','DeviceTally reads the session’s transcript on your computer when a task ends. The notice says tests passed (a test command ran after the last edit and passed), tests failed, or tests ran before more edits, and how many files are not committed. It reports what happened. It does not judge whether the code is right.'),
('How do I get a notification when Claude Code is done or needs me?','The menu-bar or tray icon turns while Claude Code works, shows ! when it needs you and a check when it is done. A notice names the prompt, how long it took and whether the tests passed, with one sound for done and another for needs you. The same alerts can go to Telegram, ntfy, Slack, Discord or any webhook.'),
('Can I change the sound, or turn it off for one project?','Yes. Pick a sound for done and another for everything else, from the sounds on your computer. Each project can have its own mix of banner, sound and phone, or none, and quiet hours silence them all.'),
('Can I answer Claude Code from my phone?','Yes, once you turn it on. Permission prompts go to Telegram or ntfy with Allow and Deny. In Telegram you can also reply to an agent’s message, and it carries on with your reply as its next instruction. Only the chat you set up is listened to, and anyone in that chat can answer, so keep it private.'),
('Is Claude Code getting worse, or is it me?','The Quality screen counts six signals a day from your own sessions: tool errors, reads per edit, interrupts, tool calls per prompt, output per reply and compactions. Days when Claude Code changed version are marked. They are signals, not proof, and they stay on your computer.'),
('How do I check my Claude Code 5-hour and weekly limits?','DeviceTally shows both, with when each resets and when you will run out at your current pace. It works with Claude Pro and Max plans.'),
('Is DeviceTally a ccusage alternative?','It counts cost per model the same way as ccusage. It adds what a usage report can’t: whether a finished task’s tests really ran, quality signals over time, and alerts when an agent is stuck or needs you.'),
('Does it slow Claude Code down or send my code anywhere?','No. Its hooks write a line to a local file, about 1 ms each. On one computer there is no account, no server and no telemetry. If you turn on phone alerts, those messages go through the service you choose, with secrets taken out first.'),
('Why does macOS say DeviceTally is damaged or can’t be verified?','It isn’t damaged. DeviceTally is not notarized by Apple, because that needs a paid developer account, and macOS refuses such apps when a browser downloaded them. One line in Terminal removes that mark: '+XATTR+'. The one-line install avoids the message altogether. Every build also has a public record you can verify with gh attestation verify.'),
('Is it free?','Yes. It is MIT-licensed, with no paid tier. Sharing one view between several computers runs on Cloudflare’s free plan or your own server.'),
]
app={'@type':'SoftwareApplication','@id':SITE+'#app','name':'DeviceTally','description':'Free, open-source menu-bar app that shows what your coding agents actually did: whether tests ran after the last edit and passed, uncommitted files, stuck agents, and daily quality signals for Claude Code.','applicationCategory':'DeveloperApplication','operatingSystem':'macOS, Windows, Linux','license':'https://opensource.org/licenses/MIT','isAccessibleForFree':True,'offers':{'@type':'Offer','price':'0','priceCurrency':'USD'},'url':SITE,'downloadUrl':SITE+'#install','sameAs':[GH],'image':SITE+'og.jpg','screenshot':SITE+'img/agents.webp','author':{'@type':'Person','name':'Bipul Nath','url':'https://bipul.site/','sameAs':['https://github.com/bipul0525']},
'featureList':['Shows whether tests ran after the last edit and passed','Alerts for stuck agents and two agents editing the same file','A sound for done and another for needs you, set per project, with quiet hours','Menu-bar items for agents, plan limits, CPU, memory, network, disk and battery','Daily quality signals with Claude Code version changes marked','Allow or deny permission prompts from a card or a phone','Tell an agent what to do next from Telegram','5-hour and weekly plan limits with a forecast','Token usage and cost by project, model and computer']}
ld={'@context':'https://schema.org','@graph':[{'@type':'WebSite','@id':SITE+'#site','url':SITE,'name':'DeviceTally','inLanguage':'en'},app,{'@type':'FAQPage','@id':SITE+'#faq','mainEntity':[{'@type':'Question','name':q,'acceptedAnswer':{'@type':'Answer','text':a}} for q,a in faq]}]}
T='DeviceTally: see if Claude Code really ran the tests'
D='Free menu-bar app for Claude Code. When an agent says done, see whether the tests ran after the last edit, what isn’t committed and which agent is stuck.'
e=html.escape
def row(c): return f'<div class="row"><code tabindex="0">{e(c)}</code><button type="button" class="copy" data-copy="{e(c)}">Copy</button></div>'
ICON='<svg viewBox="0 0 16 16" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8"/></svg>'
def notice(kind,title,time,l1,l2):
    return f'<div class="notice {kind}" role="img" aria-label="Sample notice: {e(l1)}. {e(l2)}"><span class="nt"><img src="/favicon.png" alt="" width="22" height="22">{title}<i>{time}</i></span><span class="nb"><b class="dot"></b><span><strong>{l1}</strong>{l2}</span></span></div>'
def table():
    rows=[('Were the tests run after the last edit?',1,0,0),('Quality signals over time',1,0,0),('Alerts for stuck agents',1,0,0),('History across several computers',1,0,0),('Which agent is working, waiting or done',1,0,1),('Plan limits with a forecast',1,1,'Limits only'),('Tokens and cost',1,1,1)]
    c=lambda x: '<td class="y">Yes</td>' if x==1 else '<td class="n">No</td>' if x==0 else f'<td>{x}</td>'
    return ''.join(f'<tr><th scope="row">{a}</th>{c(b)}{c(d)}{c(f)}</tr>' for a,b,d,f in rows)
def play(kind,sound,title,l1,l2):
    return f'<button type="button" class="notice {kind} play" data-sound="{sound}"><span class="nt"><img src="/favicon.png" alt="" width="22" height="22">{title}<i>{SPEAKER} Play</i></span><span class="nb"><b class="dot"></b><span><strong>{l1}</strong>{l2}</span></span></button>'
SPEAKER='<svg width="17" height="17" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6.2h2.5L9 3.5v9L5.5 9.8H3z"/><path d="M11.2 6a3 3 0 0 1 0 4M13 4.2a5.6 5.6 0 0 1 0 7.6"/></svg>'
# The menu bar on the page: key, what the item shows, its name, heading, words, picture height at 380 wide, picture text.
ITEMS=[
('agent','<b class="bang">!</b>','Agents','Who is working, who is waiting','The icon turns while agents work. As soon as one needs you, it shows this ! instead. Its panel lists each one with its context, and what finished today.',HEIGHTS['agent'],'Agents panel: one working, one needs you, five done today, with a list of finished tasks'),
('tokens','5H 62%','Plan limit','Will the limit last?','Your 5-hour and weekly Claude limits against an even pace, with today’s tokens and what they would cost at API prices.',HEIGHTS['tokens'],'Usage panel: 81 million tokens today, 5-hour limit at 62%, weekly limit at 71%'),
('cpu','CPU 32%','CPU','What is making the fan spin','Load, temperature and the processes behind them. Memory has a panel like it.',HEIGHTS['cpu'],'CPU panel: 32% load, 58 degrees, and the top processes'),
('net','↑ 71K ↓ 520K','Network','Is it the <span class="nb1">Wi-Fi</span> or the agent?','Upload and download as they happen, and a connection check with its delay and every failed try.',HEIGHTS['net'],'Network panel: download and upload speed, and connection checks'),
('battery','<b class="batt"></b>78%','Battery','How long you have left','Time left, battery health, charge cycles and how much power the Mac is drawing.',HEIGHTS['battery'],'Battery panel: 4 hours 25 minutes left, 91% health, 212 cycles'),
]
def menubar():
    strip=''.join(f'<button type="button" tabindex="-1" data-for="m-{k}"{" class=on" if i==0 else ""}>{shown}</button>' for i,(k,shown,*_) in enumerate(ITEMS))
    tabs=''.join(f'<button type="button" role="tab" id="m-{k}" aria-selected="{"true" if i==0 else "false"}" aria-controls="p-{k}">{n}<i aria-hidden="true"></i></button>' for i,(k,_,n,*_x) in enumerate(ITEMS))
    spans='<div class="spans" role="group" aria-label="Period">'+''.join(f'<button type="button" data-src="/img/panel-tokens{f}.webp" aria-label="{l}"></button>' for f,l in [('','Today'),('-7','7 days'),('-30','30 days')])+'</div>'
    panes=''.join(f'<div class="pane" role="tabpanel" id="p-{k}" aria-labelledby="m-{k}"{"" if i==0 else " hidden"}><div class="say"><h3>{h}</h3><p>{w}</p></div><div class="panel"><img src="/img/panel-{k}.webp" alt="{e(alt)}" width="760" height="{2*ht}" loading="lazy">{spans if k=="tokens" else ""}</div></div>' for i,(k,_,n,h,w,ht,alt) in enumerate(ITEMS))
    return f'<div class="desk"><div class="mbar" aria-hidden="true"><span class="try">Try it: press any item <b>→</b></span><div>{strip}</div></div><div class="picks" role="tablist" aria-label="Menu-bar items">{tabs}</div>{panes}</div>'
page=f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{T}</title>
<meta name="description" content="{D}">
<link rel="canonical" href="{SITE}">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta name="theme-color" content="#3e6cc0">
<meta property="og:type" content="website">
<meta property="og:site_name" content="DeviceTally">
<meta property="og:title" content="Your agent says done. See the proof.">
<meta property="og:description" content="{D}">
<meta property="og:url" content="{SITE}">
<meta property="og:image" content="{SITE}og.jpg">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="A flock of 3D sheep, one per coding agent, with ear tags reading tests stale and tests passed">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.png" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preload" href="/fonts/gabarito.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css">
<script type="module" src="/main.js"></script>
<script type="application/ld+json">{json.dumps(ld,ensure_ascii=False)}</script>
</head>
<body>
<a class="skip" href="#install">Skip to install</a>
<header class="bar">
  <a class="brand" href="/"><img src="/favicon.png" alt="" width="34" height="34">DeviceTally</a>
  <nav aria-label="Main"><a href="#alerts">Alerts</a><a href="#answer">From your phone</a><a href="#quality">Quality</a><a href="#menubar">Menu bar</a><a href="#faq">Questions</a><a class="gh" href="{GH}" aria-label="DeviceTally on GitHub" title="GitHub">{ICON}</a><a class="pill" href="#install">Install</a></nav>
</header>
<main>
<section class="story" aria-label="What DeviceTally tells you">
  <div class="stage">
    <picture><source media="(max-width: 860px)" srcset="/img/flock-tall.webp"><img class="poster" src="/img/flock.webp" alt="A flock of sheep on a blue hill, one for each coding agent. One ear tag reads: web-app, tests stale. Another reads: api, tests passed." width="1600" height="1000" fetchpriority="high"></picture>
    <canvas aria-hidden="true"></canvas>
    <div class="steps">
      <div class="step on">
        <h1>Your agent says done. See&nbsp;the&nbsp;proof.</h1>
        <p>DeviceTally is a free menu-bar app that checks what Claude Code actually did: whether the tests ran after the last edit, what isn’t committed, and which agent is stuck.</p>
        <div class="acts"><a class="btn" href="#install">Install DeviceTally</a><a class="btn ghost icon" href="{GH}">{ICON} GitHub</a></div>
        <p class="small">macOS, Windows and Linux. No account.</p>
      </div>
      <div class="step">
        <h2>web-app says it’s done.</h2>
        <p>It ran the tests, then made three more edits. Nothing has checked those edits, and its last message didn’t mention it.</p>
        {notice('warn','Tests stale','12 min','Claude Code finished · web-app','“Add rate limits” · tests ran before 3 more edits')}
      </div>
      <div class="step">
        <h2>api says it’s done too.</h2>
        <p>This one holds up. The tests ran after the last edit and passed, so you can go straight to reading the change.</p>
        {notice('ok','Done','7 min','Claude Code finished · api','“Fix the flaky login test” · tests passed')}
      </div>
      <div class="step">
        <h2>mobile is going in circles.</h2>
        <p>The same command has failed four times in a row. You hear about it now, not when you come back an hour later.</p>
        {notice('warn','Looks stuck','18 min','Claude Code · mobile','npm run lint failed 4 times in a row')}
      </div>
      <div class="step">
        <h2>You can stop counting them.</h2>
        <p>One small mark in your menu bar shows whether your agents are working, waiting for you, or done.</p>
        <ul class="states"><li><b class="s1"></b>Working</li><li><b class="s2">!</b>Needs you</li><li><b class="s3">✓</b>Done</li></ul>
      </div>
    </div>
  </div>
</section>

<section class="wrap split" id="agents">
  <div class="txt"><h2>Every agent, in one window</h2>
  <p>See what each one is running, which files it changed, and how full its context is. When one stops, type the next step right there.</p>
  <p>If two agents start editing the same file, you get an alert. On a Mac, Go brings that agent’s own window to the front.</p></div>
  <img class="shot" src="/img/agents.webp" alt="DeviceTally’s Agents screen: mobile needs you, api is running npm test, and two agents have stopped and are ready for a next step" width="1600" height="1025" loading="lazy">
</section>

<section class="wrap" id="alerts">
  <div class="split rev">
    <div class="txt"><h2>Done, or needs you? You’ll hear which.</h2>
    <p>One sound means an agent is done. Another means it needs you. Pick both from the sounds on your computer.</p>
    <p>Each project gets its own mix of banner, sound and phone. Quiet hours silence them all.</p></div>
    <div class="plays">{play('ok','done','Done','Claude Code finished · api','Fix the flaky login test · tests passed')}{play('warn','wait','Needs you','Claude Code needs you · mobile','A question about the camera permission')}
    <p class="small">Press one to hear it. These two sounds were made for this page; the app plays your system’s own, Glass and Ping on a Mac.</p></div>
  </div>
  <picture><source media="(max-width: 860px)" srcset="/img/alerts-tall.webp" width="780" height="548"><img class="shot route" src="/img/alerts.webp" alt="The Alerts screen: for each project, a banner, a sound and a phone alert can be switched on or off for done, needs you, long task and plan limit" width="1466" height="548" loading="lazy"></picture>
</section>

<section class="phone" id="answer"><div class="wrap split rev">
  <div class="txt"><h2>Answer from the sofa</h2>
  <p>Connect a Telegram chat and each agent reports there. Reply to its message and it carries on with what you wrote.</p>
  <p>Permission prompts arrive with Allow and Deny. Your computer keeps asking too, and the first answer counts.</p>
  <p class="small">You turn this on yourself, for one chat. Anyone in that chat can answer, so keep it private.</p></div>
  <div class="chat" role="img" aria-label="Sample Telegram chat: api reports that it is done and tests passed. The reply says: now add a test for expired tokens. The agent has received it.">
    <div class="msg"><b>api is done</b><span>“Fix the flaky login test”</span><span>Tests passed. 2 files changed.</span><em>The login test waited on a real clock. It uses a fake one now.</em></div>
    <div class="keys"><span>Carry on</span><span>Run the tests</span><span>Commit this</span></div>
    <div class="msg me">Now add a test for expired tokens <i>👍</i></div>
    <div class="msg"><b>mobile asks to run</b><code>npm install expo-camera</code></div>
    <div class="keys"><span>Allow</span><span>Deny</span></div>
  </div>
</div></section>

<section class="wrap" id="quality">
  <div class="lead"><h2>Did Claude get worse, or is it just today?</h2>
  <p>DeviceTally keeps your own record: six signals a day from your own sessions, with a line on the day Claude Code changed version. They are signals, not proof, and they never leave your computer.</p></div>
  <img class="shot" src="/img/quality.webp" alt="The Quality screen: tool errors went from 3.1% to 6.5% after Claude Code changed version, while reads per edit stayed level" width="1600" height="1025" loading="lazy">
</section>

<section class="wrap" id="menubar">
  <div class="lead"><h2>The rest of your menu bar, too</h2>
  <p>Agents, limits, tokens, CPU, temperature, memory, network, disk, battery and a clock. Show the ones you want, or fold them into one. Each opens its own panel.</p></div>
  {menubar()}
  <p class="small note">On a Mac you also set each item’s label, size, colour, font and order. On Windows the numbers show when you point at the tray icon, and on Linux beside it.</p>
</section>

<section class="wrap more"><h2>Also in the box</h2>
  <dl>
    <div><dt>Plan limits, with a forecast</dt><dd>Your 5-hour and weekly Claude limits, and when you’ll run out at this pace.</dd></div>
    <div><dt>Where the tokens went</dt><dd>By project, model and tool, from the history you already have. Codex, OpenCode and Kimi are counted too.</dd></div>
    <div><dt>Fewer permission prompts</dt><dd>See which safe prompts keep interrupting you and always allow them in one click. Risky commands are never offered.</dd></div>
    <div><dt>All your computers</dt><dd>One view across machines, on your own free Cloudflare account or any Docker host.</dd></div>
    <div><dt>Notices from the notch</dt><dd>On a Mac with a notch, they grow out of it, over full-screen apps too. Elsewhere they show at the top of the screen.</dd></div>
    <div><dt>Free up disk space</dt><dd>See what Xcode, npm, Cargo, Ollama models and other caches use, and what is safe to remove. You see the list before anything moves to the Bin.</dd></div>
    <div><dt>Long commands, too</dt><dd>A notice when a build or test run of 30 seconds or more ends, and whether it failed. Off until you turn it on, for zsh.</dd></div>
    <div><dt>Works in a terminal</dt><dd><code>devicetally agents</code>, <code>drift</code> and <code>usage</code>, with <code>--json</code> for scripts.</dd></div>
  </dl>
</section>

<section class="install" id="install"><div class="wrap">
  <h2>Install DeviceTally</h2>
  <p>Free, and always the newest version.</p>
  <div class="tabs" role="tablist" aria-label="Your system"><button type="button" role="tab" aria-selected="true" aria-controls="c-mac">Mac</button><button type="button" role="tab" aria-selected="false" aria-controls="c-win">Windows</button><button type="button" role="tab" aria-selected="false" aria-controls="c-linux">Linux</button></div>
  <div class="how" role="tabpanel" id="c-mac">
    <div class="files"><a class="btn" href="/get/mac-apple-silicon" download>Download for Apple silicon</a><a class="btn ghost" href="/get/mac-intel" download>Download for Intel</a><span class="small">M1 or newer is Apple silicon. Not sure? Apple menu, About This Mac.</span></div>
    <ol>
      <li><h3>Drag it into Applications</h3><p>Open the downloaded .dmg and drag DeviceTally into the Applications folder. Don’t open it yet.</p></li>
      <li><h3>Paste this line into Terminal</h3>{row(XATTR)}<p>Press <b>Command</b> and <b>Space</b>, type Terminal, press Return, then paste the line and press Return again. It prints nothing when it works.</p></li>
      <li><h3>Open DeviceTally</h3><p>Choose <b>Just this computer</b>, and you’re set.</p></li>
    </ol>
    <aside><h3>Why does macOS say it’s damaged?</h3><p>It isn’t. macOS marks everything you download, and refuses marked apps that Apple hasn’t checked. That check needs a paid Apple developer account, which this free project doesn’t have.</p><p>The line removes that mark from DeviceTally only. If you already saw the message, click <b>Done</b> or <b>Cancel</b>, not <b>Move to Bin</b>, then paste the line.</p></aside>
    <div class="alt"><h3>Or let Terminal do all of it</h3><p>This downloads, checks, installs and opens it. You won’t see the message.</p>{row(MAC)}<details><summary>I use Homebrew</summary>{row(BREW)}<p>If Homebrew asks you to trust the tap, run <code>brew trust bipul0525/devicetally</code> and try again.</p></details></div>
  </div>
  <div class="how" role="tabpanel" id="c-win" hidden>
    <div class="files"><a class="btn" href="/get/windows" download>Download for Windows</a><a class="btn ghost" href="/get/windows-arm" download>Windows on ARM</a></div>
    <ol>
      <li><h3>Run the installer</h3><p>Open the downloaded .exe file.</p></li>
      <li><h3>If a blue window warns you</h3><p>Click <b>More info</b>, then <b>Run anyway</b>.</p></li>
      <li><h3>Open DeviceTally</h3><p>Choose <b>Just this computer</b>, and you’re set.</p></li>
    </ol>
    <aside><h3>Why does Windows warn me?</h3><p>SmartScreen warns about apps without a paid publisher certificate. This free project doesn’t have one.</p></aside>
    <div class="alt"><h3>Or use PowerShell</h3>{row(WIN)}</div>
  </div>
  <div class="how" role="tabpanel" id="c-linux" hidden>
    <div class="files"><a class="btn" href="/get/appimage" download>Download AppImage</a><a class="btn ghost" href="/get/deb" download>.deb</a><a class="btn ghost" href="/get/rpm" download>.rpm</a><a class="btn ghost" href="/get/appimage-arm" download>AppImage for ARM</a></div>
    <ol>
      <li><h3>Make the AppImage runnable</h3>{row('chmod +x ~/Downloads/DeviceTally_*.AppImage')}<p>With the .deb or .rpm, install it with your package manager instead.</p></li>
      <li><h3>Open DeviceTally</h3><p>Choose <b>Just this computer</b>, and you’re set.</p></li>
    </ol>
    <div class="alt"><h3>Or let the terminal do all of it</h3>{row(MAC)}</div>
  </div>
</div></section>

<section class="wrap" id="compare"><h2>How it compares</h2>
  <div class="scroll" tabindex="0" role="region" aria-label="Comparison table"><table><thead><tr><td></td><th scope="col">DeviceTally</th><th scope="col">ccusage</th><th scope="col">Claude Code’s agent view</th></tr></thead><tbody>{table()}</tbody></table></div>
  <p class="small">From each project’s own pages, December 2026. Not tested side by side.</p>
</section>

<section class="wrap" id="faq"><h2>Questions</h2>
  {''.join(f'<details><summary>{e(q)}</summary><p>{e(a)}</p></details>' for q,a in faq)}
</section>
</main>
<footer>
  <div class="night-scene"><picture><source media="(max-width: 860px)" srcset="/img/night-tall.webp"><img class="asleep" src="/img/night.webp" alt="The flock asleep on the hill under the stars" width="2000" height="1000" loading="lazy"></picture></div>
  <div class="wrap">
    <div class="bye"><h2>Get some sleep. You’ll know when it’s really done.</h2><div class="acts"><a class="btn" href="#install">Install DeviceTally</a><a class="btn ghost icon" href="{GH}">{ICON} GitHub</a></div></div>
    <div class="ends">
      <div class="made"><a class="brand" href="/"><img src="/favicon.png" alt="" width="34" height="34">DeviceTally</a><p>Free and open source, made by <a href="https://bipul.site/">Bipul Nath</a>.</p></div>
      <nav aria-label="On this page"><h3>On this page</h3><a href="#alerts">Alerts</a><a href="#answer">From your phone</a><a href="#quality">Quality</a><a href="#menubar">Menu bar</a><a href="#compare">How it compares</a><a href="#faq">Questions</a></nav>
      <nav aria-label="Project"><h3>Project</h3><a href="{GH}/blob/main/CHANGELOG.md">Changelog</a><a href="{GH}/blob/main/docs/privacy.md">Privacy</a><a href="{GH}/issues">Report a problem</a><a href="{GH}/blob/main/LICENSE">MIT license</a></nav>
      <nav aria-label="Maker"><h3>Maker</h3><a href="https://bipul.site/">bipul.site</a><a href="https://github.com/bipul0525">More on GitHub</a></nav>
    </div>
    <p class="fine">Independent project, not affiliated with Anthropic, OpenAI or Cloudflare.</p>
  </div>
</footer>
</body></html>
'''
open('public/index.html','w').write(page)
open('public/404.html','w').write(f'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Page not found | DeviceTally</title><meta name="robots" content="noindex"><link rel="icon" href="/favicon.png"><link rel="stylesheet" href="/style.css"></head><body><main class="lost"><img src="/img/icon.png" alt="" width="120" height="120"><h1>This one wandered off.</h1><p>There is no page at this address.</p><a class="btn" href="/">Go to the start page</a></main></body></html>')
open('public/robots.txt','w').write(f'User-agent: *\nAllow: /\nDisallow: /get/\n\nSitemap: {SITE}sitemap.xml\n')
import datetime
open('public/sitemap.xml','w').write(f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>{SITE}</loc><lastmod>{datetime.date.today()}</lastmod></url></urlset>\n')
open('public/llms.txt','w').write(f'# DeviceTally\n\n> {D}\n\nInstall (macOS, Linux): {MAC}\nInstall (Windows, PowerShell): {WIN}\nSource (MIT): {GH}\n\n'+'## Links\n\n- [Source and README]('+GH+'): install, settings, self-hosting\n- [Changelog]('+GH+'/blob/main/CHANGELOG.md): what each version changed\n- [Privacy]('+GH+'/blob/main/docs/privacy.md): what is read, and what leaves the computer\n\n'+'\n\n'.join(f'## {q}\n\n{a}' for q,a in faq)+'\n')
open('public/_headers','w').write('/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Frame-Options: DENY\n  Content-Security-Policy: default-src \'self\'; img-src \'self\' data: blob:; style-src \'self\' \'unsafe-inline\'; script-src \'self\' https://static.cloudflareinsights.com; connect-src \'self\' https://cloudflareinsights.com; object-src \'none\'; base-uri \'self\'; frame-ancestors \'none\'\n/fonts/*\n  Cache-Control: public, max-age=31536000, immutable\n/img/*\n  Cache-Control: public, max-age=86400\n')
