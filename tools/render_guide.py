"""Render the linked GitHub guide from text and the captured Studio and website artwork."""
from pathlib import Path
from html import escape
from random import Random
from xml.etree import ElementTree
import math

root = Path(__file__).resolve().parents[1]
out = root / "assets/readme"
repo = "https://github.com/AmjadAAYD/Voltgeist"
releases = repo + "/releases"
site = "https://voltgeist.app/"
workshop = "https://workshop.voltgeist.app/"
faq = "https://faq.voltgeist.app/"
ink, paper, lemon, mauve = "#0a081b", "#fffaf2", "#efff43", "#c7b4ff"
lav = "#eae4ff"
parts = []


def link(path, url, alt, width=1200):
    if "/" not in path:
        path = "assets/readme/" + path
    assert (root / path).exists(), path
    assert url.startswith("https://") or (root / url.split("#")[0]).exists(), url
    parts.append(f'<a href="{escape(url)}"><img src="{path}" width="{math.floor(width / 12 * 10000)/10000:g}%" align="top" alt="{escape(alt)}"></a>')


def text(x, y, s, size=31, c=paper, bold=False, anchor="start", tracking=-.6):
    return f'<text x="{x}" y="{y}" text-anchor="{anchor}" fill="{c}" font-weight="{700 if bold else 400}" font-size="{size}" letter-spacing="{tracking}">{escape(s)}</text>'


def lines(x, y, rows, c=paper, size=31, spacing=43):
    return "".join(text(x, y+i*spacing, s, size, c) for i,s in enumerate(rows))


def band(name, h, body, url, alt, bg=ink, end=None, w=1200, stars=False):
    seed = Random(name)
    defs = f'<linearGradient id="b" x2="0" y2="1"><stop stop-color="{bg}"/><stop offset="1" stop-color="{end or bg}"/></linearGradient>'
    sky = ""
    if stars:
        sky = "".join(f'<circle cx="{seed.randrange(w)}" cy="{seed.randrange(h)}" r="{seed.choice([.8,1.5,2])}" opacity=".{seed.randrange(1,4)}" fill="white"/>' for _ in range(h//2))
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" role="img"><title>{escape(alt)}</title><style>text{{font-family:Arial,Helvetica,sans-serif}}</style><defs>{defs}</defs><rect width="{w}" height="{h}" fill="url(#b)"/>{sky}{body}</svg>'
    ElementTree.fromstring(svg)
    (out / (name+".svg")).write_text(svg,encoding="utf-8")
    link(name+".svg",url,alt,w)


def nav(id, items, bg=ink, fg=lemon):
    w = 1200 // len(items)
    for i, (s, url) in enumerate(items):
        label = text(w/2,62,s+" ↗",30,fg,True,"middle")
        band(f"{id}-{i}",103, f'<path d="M20 0H{w-20}" stroke="{fg}" opacity=".34" stroke-width="2"/>'+label, url,s,bg,w=w)


def paragraph(id, title, rows, url, bg=ink, end=None, color=paper, accent=lemon, stars=True):
    a = text(52,78,title,51,accent,True,tracking=-2)+lines(54,143,rows,color)
    band(id,154+len(rows)*43,a,url,title+". "+" ".join(rows),bg,end,stars=stars)


link("summit.webp",site,"Voltgeist. Free and open-source controller studio for Windows and Linux. Visit voltgeist.app.")
link("get.webp",releases,"Download from GitHub Releases",441.666)
link("website.webp",site,"Website",326.666)
link("workshop.webp",workshop,"Workshop",431.666)
nav("explore",[("Studio tour",site+"#studio"),("Controllers",site+"#controllers"),("FAQ",faq),("Text guide","GUIDE.md")])
intro=["Tune a stick for slower turns, move jump to a rear paddle or put a", "looping animation on your controller. Save a profile for each game."]
a=text(52,69,"Free and open source for Windows and Linux.",45,paper,True,tracking=-1.8)+lines(54,133,intro,"#d5cdeb",33,45)
band("start",225,a,"README.plain.md","Open the manual. "+" ".join(intro),stars=True)
# Cloudflare serves both READMEs from the verified repository feed.
parts.append(f'<a href="{releases}"><img src="https://voltgeist.app/api/figures.svg" width="100%" align="top" alt="Voltgeist file downloads, stars, forks and current version. Browse GitHub Releases."></a>')
link("studio.webp","docs/screenshots/studio-rgb.webp","Inside Studio. Open the full Cyclone 2 lighting editor screenshot.")
for key, label, img in [("stick","Stick response","curves"),("assign","Paddle mapping","buttons"),("rumble","Audio haptics","rumble"),("screen","Screen animation","wave")]:
    link(key+".webp","docs/screenshots/studio-"+img+".webp","Full-size screenshot. "+label,600)
link("response.svg",site+"#curves","Try a curve that turns half stick travel into a quarter of the output.")
paragraph("browser","Try it on voltgeist.app ↗",["Open any Studio screenshot above for a closer look. Or try the","browser editor below and design a 160 × 80 animation of your own."],site,"#24154c","#09081c")
link("display-demo.webp",site+"#display","Watch typed text appear on the X20 Pro screen. Open the live editor to enter your name.")
band("editor",162,lines(54,62,["Type a name, choose a scene and save a GIF or PNG locally. To use it", "on your X20 Pro, import the file in Studio’s Front Display Director."]),site+"#display","Create a GIF or PNG in the browser and import it in Front Display Director.","#150e34",ink,stars=True)
nav("web",[("Website",site),("Screen editor",site+"#display"),("App tour",site+"#studio")])
a=text(52,101,"Get playing.",82,ink,True,tracking=-4)+text(1142,92,"Download from Releases ↗",35,ink,True,"end")
band("playing",153,a,releases,"Get playing. Download from GitHub Releases.",lemon)
for i,(os,forms,rows) in enumerate([
    ("Windows","10 / 11  ·  x64",["Use Setup for a regular install, the portable EXE","to run directly or MSI for Windows Installer."]),
    ("Linux","x86-64",["Open an AppImage, install a DEB on Debian or","Ubuntu, or extract the setup archive for its launcher."])]):
    a=text(53,77,os,43,ink,True)+text(54,122,forms,28,"#514472",True)+lines(378,67,rows,ink,31)
    band("platform"+str(i),169,a,releases,os+". "+" ".join(rows),lav if i==0 else "#dbd1ff")
paragraph("upgrade","Coming from X20CTL? ↗",["Older files can still use the X20CTL name. Back up your", "profiles, keep the same package type and check the file against", "SHA256SUMS.txt from the matching release."],"UPGRADING.md","#dbd1ff",lav,ink,"#4924bd",False)
nav("install",[("Releases",releases),("Checksums",releases+"/latest"),("Upgrade guide","UPGRADING.md")],lav,ink)
a=text(52,89,"Your first profile",63,paper,True,tracking=-3)
steps=[["Connect your controller in Studio. To explore without hardware,", "choose Add Controller and then Assign Offline."],["Save your current setup. Change the inner deadzone, then test", "how far the stick moves before the input registers."],["Apply the change to a supported memory bank or save a PC", "profile. Link the profile to a game in your library."]]
for i,rows in enumerate(steps):
    a+=text(53,188+i*135,"0"+str(i+1),48,lemon,True)+lines(159,179+i*135,rows)
band("steps",549,a,"docs/screenshots/studio-overview.webp","Your first profile. "+" ".join(sum(steps,[])),ink,"#281960",stars=True)
link("lineup.webp",site+"#controllers","Find your controller in the interactive lineup.")
a=text(53,89,"What works on my controller?",61,ink,True,tracking=-2.8)
band("hardware",140,a,"README.plain.md#supported-hardware","Controller compatibility by model and connection.","#c2aaff",lav)
for i,(brand,title,rows) in enumerate([
    ("EasySMX","X20 Pro  /  X20",["Remap rear buttons, tune vibration and edit RGB.", "The Pro adds screen art and six rear controls."]),
    ("EasySMX","X10  /  D10",["X10 supports BLE remaps and motor tests. D10", "offers USB motion telemetry and PC Mode."]),
    ("EasySMX","X15  /  X05 Pro  /  Dune 8K",["Try live inputs and PC profiles for stick curves,", "keyboard shortcuts and macros."]),
    ("GameSir","G7 Pro 8K  /  Pro  /  SE",["Adjust onboard profiles, stick response and trigger", "settings. Available lights and motors vary."]),
    ("GameSir","Cyclone 2  /  Tarantula Pro 8K",["Edit four lighting zones on Cyclone 2 or map", "extra inputs on the Tarantula."]),
    ("Xbox","Wireless  /  Elite Series 2",["View inputs and available battery data. Use PC", "Mode for mapping and curves on other pads too."])]):
    a='<path d="M54 1H1146" stroke="#b8abd5" stroke-width="2"/>'+text(53,62,brand,37,"#4924bd",True)+text(54,108,title,26,ink,True)+lines(467,61,rows,ink,29,43)
    band("family"+str(i),155,a,"README.plain.md#supported-hardware",brand+" "+title+". "+" ".join(rows),lav)
paragraph("transport","USB, Bluetooth or receiver? ↗",["A pad may send button presses over one connection and need a", "different one for settings. Check the model guide before changing", "drivers. If Studio still can’t see your pad, try troubleshooting."],"IF-YOUR-CONTROLLER-ISNT-WORKING.md",lav,"#c2aaff",ink,"#361895",False)
a=text(52,99,"More inside Studio",72,paper,True,tracking=-3)
for j in range(10):
    pts=" ".join(f"{x},{72+math.sin(x*.034+j*.12)*(.12+.88*math.sin((x-740)/430*math.pi)**2)*(21+j*3):.2f}" for x in range(740,1160,4))
    a+=f'<polyline fill="none" stroke="#d3fe50" points="{pts}" stroke-width="1.5"/>'
band("deeper",156,a,"README.plain.md#core-capabilities","More inside Studio.",ink,stars=True)
for i,(title,rows,url) in enumerate([
    ("Games and profiles",["Inspect memory banks, save a layout per game", "and show the controller and battery overlay."],"docs/screenshots/studio-overview.webp"),
    ("PC Mode",["Map controls to keyboard or mouse input using", "ViGEmBus on Windows or uinput on Linux."],"README.plain.md#installation"),
    ("Lighting and feel",["Sync vibration with game audio or edit RGB", "keyframes on supported hardware."],"docs/screenshots/studio-rumble.webp"),
    ("Diagnostics",["Try Smart Diagnosis or Disconnect Watchdog", "for drift and intermittent USB dropouts."],"IF-YOUR-CONTROLLER-ISNT-WORKING.md"),
    ("Make it yours",["Choose English, French, German, Spanish,", "Japanese or Arabic and adjust visual effects."],"README.plain.md#core-capabilities")]):
    a=text(53,75,title+" ↗",35,lemon,True)+lines(436,59,rows)
    colors=[ink,"#120f2e","#1a1240","#21155b","#18204e","#091c31"]
    band("tool"+str(i),144,a,url,title+". "+" ".join(rows),colors[i],colors[i+1],stars=True)
link("share.webp",workshop,"Open the community Workshop.")
paragraph("people","Share a setup ↗",["Local tuning works without an account. To share, claim a handle in", "the app, publish your setup and equip a badge on your profile."],site+"#community",ink,"#171333")
nav("social",[("Members",site+"#community"),("Gallery","docs/screenshots/studio-community.webp"),("Discussions",repo+"/discussions")],"#171333")
paragraph("help","Help and development ↗",["Voltgeist runs on Rust, Tauri 2, React and TypeScript. Install the", "build prerequisites first, then run these from the repository root."],"README.plain.md#building-from-source","#171333",ink)
a='<rect x="54" y="0" width="5" height="188" fill="#b095ff"/>'
for i,cmd in enumerate(["npm ci","npm run build","cargo test --workspace","npm run tauri dev"]):
    a+=f'<text x="91" y="{34+46*i}" style="font-family:monospace" font-size="31" fill="#f2eaff">{cmd}</text>'
band("code",229,a,"GUIDE.md#help-and-development","Copy the build commands from the text guide.",ink,stars=True)
nav("support",[("FAQ",faq),("Report a bug",repo+"/issues/new/choose"),("Privacy","PRIVACY.md"),("Security","SECURITY.md")])
nav("dev",[("Build guide","README.plain.md#building-from-source"),("Verification",repo+"/actions/workflows/tests.yml"),("Changelog","CHANGELOG.md"),("GPL license","LICENSE")])
link("close.webp",site+"#about","Built after hours by Amjad AAYD. Read the project story.")
paragraph("origin","It started with my own pad.",["I’m Amjad AAYD, an independent data scientist. I bought an EasySMX", "and wanted to change how it felt. The first interface was rough.", "Seeing people compare notes in r/EasySMX and r/GameSir made", "me want to keep building it in my spare time."],site+"#about",ink,"#311726")
link("easysmx-thanks.webp","GUIDE.md#hardware-testing","Thank you, EasySMX Kiin and Team EasySMX, for supplying the EasySMX X20 Pro and X01 for testing.")
paragraph("thanks","I had help. A lot of it.",["Thanks to Monratis, Murphy605, edgardmessias, the protocol", "researchers and everyone who tested a build on real hardware.", "Voltgeist is an independent project."],site+"#credits","#311726","#1d1124")
nav("credit",[("Credits",site+"#credits"),("Contributors",repo+"/graphs/contributors"),("Contribute","CONTRIBUTING.md"),("Licenses","THIRD_PARTY.md")],"#1d1124")
paragraph("star","Help another player find it ↗",["Star the repository, share your setup or buy me a coffee. I may earn", "a commission on qualifying purchases through the EasySMX link."],repo,"#1d1124",ink)
nav("give",[("Ko-fi","https://ko-fi.com/x20ctl"),("Shop EasySMX","https://www.easysmx.com/?ref=X20CTL"),("Updates on X","https://x.com/AmjadCTL")])
nav("end",[("Text guide","GUIDE.md"),("Full manual","README.plain.md"),("Release notes",releases),("voltgeist.app",site)],lemon,ink)
(root/"README.md").write_text('<p align="center">'+''.join(parts)+'</p>\n',encoding="utf-8")
