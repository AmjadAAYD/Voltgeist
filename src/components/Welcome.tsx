import {PictureInput,savePicture} from "./ProfilePicture";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  ArrowLeft,
  Check,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { LANGUAGE_OPTIONS, tr, type AppLang } from "../i18n";
import {
  backend,
  type IdentityVaultProfile,
  isTauriRuntime,
} from "../bridge";
import type { PS5Section } from "../views/PS5ThemeShell";
import "../styles/welcome.css";

const seen = "voltgeist.welcome.complete";
export function useWelcome() {
  const [open, setOpen] = useState<boolean | null>(null);
  // Record first display as well as completion, including a close partway through setup.
  const markShown = () => {
    try {localStorage.setItem(seen,"1");localStorage.setItem("voltgeist_handle_prompt_never_v1","1")}catch{}
    if(isTauriRuntime()) void invoke("complete_welcome").catch(()=>{});
  };
  useEffect(() => {
    let active = true;
    const replay = () => setOpen(true);
    window.addEventListener("voltgeist:welcome", replay);
    let done=false;
    try { done=localStorage.getItem(seen)==="1"; }catch { /* native marker still works */ }
    if (done || !isTauriRuntime()) {
      setOpen(!done);
      if(done && isTauriRuntime()) void invoke("complete_welcome").catch(()=>{});
    }
    else
      void invoke<boolean>("welcome_seen")
        .catch(() => false)
        .then((value) => {
          if (!active) return;
          if(value)try{localStorage.setItem(seen,"1")}catch { /* native marker persists */ }
          setOpen(!value);
        });
    return () => {
      active = false;
      window.removeEventListener("voltgeist:welcome", replay);
    };
  }, []);
  return {
    open,markShown,
    finish() {
      try {localStorage.setItem(seen,"1")}catch { /* native marker persists */ }
      if (isTauriRuntime()) void invoke("complete_welcome").catch(console.warn);
      setOpen(false);
    },
  };
}

const words: Record<AppLang, string[]> = {
  EN: [
    "Continue",
    "Launch a game with a saved profile.",
    "Tune your buttons, stick curves and vibration.",
    "Share setups, chat and equip badges in the Workshop.",
    "See battery and inputs over your game. Toggle the HUD with Ctrl + Alt + O.",
    "Finish",
  ],
  FR: [
    "Continuer",
    "Lancez un jeu avec un profil enregistré.",
    "Réglez les touches, les courbes et les vibrations.",
    "Partagez vos réglages, discutez et portez vos badges.",
    "Affichez la batterie et les commandes avec Ctrl + Alt + O.",
    "Terminer",
  ],
  ES: [
    "Continuar",
    "Inicia un juego con un perfil guardado.",
    "Ajusta botones, curvas y vibración.",
    "Comparte ajustes, chatea y elige insignias.",
    "Muestra la batería y los controles con Ctrl + Alt + O.",
    "Finalizar",
  ],
  DE: [
    "Weiter",
    "Starte ein Spiel mit einem Profil.",
    "Passe Tasten, Kurven und Vibration an.",
    "Teile Einstellungen, chatte und wähle Abzeichen.",
    "Zeige Akku und Eingaben mit Strg + Alt + O an.",
    "Fertig",
  ],
  AR: [
    "متابعة",
    "شغّل لعبة بإعداداتك المحفوظة.",
    "اضبط الأزرار والمنحنيات والاهتزاز.",
    "شارك إعداداتك ودردش واختر شارتك.",
    "اعرض البطارية والمدخلات باستخدام Ctrl + Alt + O.",
    "إنهاء",
  ],
  JA: [
    "次へ",
    "保存したプロファイルでゲームを起動。",
    "ボタン、カーブ、振動を調整。",
    "設定を共有し、チャットやバッジを楽しめます。",
    "Ctrl + Alt + O で電池残量と入力を表示。",
    "完了",
  ],
  ZH: [
    "继续",
    "使用保存的配置启动游戏。",
    "调整按键、曲线和振动。",
    "分享配置、聊天并佩戴徽章。",
    "按 Ctrl + Alt + O 查看电量和输入。",
    "完成",
  ],
  PT: [
    "Continuar",
    "Inicie um jogo com um perfil salvo.",
    "Ajuste botões, curvas e vibração.",
    "Compartilhe ajustes, converse e use emblemas.",
    "Veja bateria e comandos com Ctrl + Alt + O.",
    "Concluir",
  ],
  RU: [
    "Далее",
    "Запускайте игры с сохранённым профилем.",
    "Настройте кнопки, кривые и вибрацию.",
    "Делитесь настройками, общайтесь и выбирайте значки.",
    "Ctrl + Alt + O показывает заряд и нажатия.",
    "Готово",
  ],
  KO: [
    "계속",
    "저장한 프로필로 게임을 시작하세요.",
    "버튼, 곡선, 진동을 조절하세요.",
    "설정을 공유하고 채팅하고 배지를 선택하세요.",
    "Ctrl + Alt + O로 배터리와 입력을 확인하세요.",
    "완료",
  ],
  IT: [
    "Continua",
    "Avvia i giochi con un profilo salvato.",
    "Regola pulsanti, curve e vibrazione.",
    "Condividi, chatta e scegli i distintivi.",
    "Mostra batteria e comandi con Ctrl + Alt + O.",
    "Fine",
  ],
  PL: [
    "Dalej",
    "Uruchom grę z zapisanym profilem.",
    "Dostosuj przyciski, krzywe i wibracje.",
    "Udostępniaj ustawienia, rozmawiaj i wybieraj odznaki.",
    "Pokaż baterię i przyciski skrótem Ctrl + Alt + O.",
    "Gotowe",
  ],
  TR: [
    "Devam",
    "Oyunu kayıtlı profille başlat.",
    "Düğmeleri, eğrileri ve titreşimi ayarla.",
    "Ayar paylaş, sohbet et ve rozet seç.",
    "Ctrl + Alt + O ile pil ve girdileri göster.",
    "Bitir",
  ],
};
const copy: Record<AppLang, string[]> = {
  EN: [
    "Welcome to Voltgeist",
    "Choose your language",
    "Join the community?",
    "Choose a public handle or keep playing as a guest.",
    "Continue as guest",
    "Claim handle",
    "Back",
    "End tour",
  ],
  FR: [
    "Bienvenue sur Voltgeist",
    "Choisissez votre langue",
    "Rejoindre la communauté ?",
    "Choisissez un pseudo public ou continuez sans compte.",
    "Continuer sans compte",
    "Créer mon pseudo",
    "Retour",
    "Quitter la visite",
  ],
  ES: [
    "Te damos la bienvenida a Voltgeist",
    "Elige tu idioma",
    "¿Unirte a la comunidad?",
    "Elige un alias público o continúa como invitado.",
    "Continuar como invitado",
    "Reservar alias",
    "Atrás",
    "Salir de la guía",
  ],
  DE: [
    "Willkommen bei Voltgeist",
    "Sprache auswählen",
    "Community beitreten?",
    "Wähle einen öffentlichen Namen oder spiele als Gast.",
    "Als Gast fortfahren",
    "Namen sichern",
    "Zurück",
    "Tour beenden",
  ],
  AR: [
    "مرحبًا بك في Voltgeist",
    "اختر لغتك",
    "هل تنضم إلى المجتمع؟",
    "اختر اسمًا عامًا أو تابع كضيف.",
    "المتابعة كضيف",
    "حجز الاسم",
    "رجوع",
    "إنهاء الجولة",
  ],
  JA: [
    "Voltgeist へようこそ",
    "言語を選んでください",
    "コミュニティに参加しますか？",
    "公開ユーザー名を選ぶか、ゲストとして続けます。",
    "ゲストとして続ける",
    "ユーザー名を取得",
    "戻る",
    "ツアーを終了",
  ],
  ZH: [
    "欢迎使用 Voltgeist",
    "选择语言",
    "加入社区？",
    "选择公开用户名或以访客身份继续。",
    "以访客身份继续",
    "注册用户名",
    "返回",
    "结束导览",
  ],
  PT: [
    "Boas-vindas ao Voltgeist",
    "Escolha seu idioma",
    "Entrar na comunidade?",
    "Escolha um nome público ou continue como visitante.",
    "Continuar como visitante",
    "Reservar nome",
    "Voltar",
    "Encerrar tour",
  ],
  RU: [
    "Добро пожаловать в Voltgeist",
    "Выберите язык",
    "Вступить в сообщество?",
    "Выберите публичное имя или продолжите как гость.",
    "Продолжить как гость",
    "Занять имя",
    "Назад",
    "Завершить обзор",
  ],
  KO: [
    "Voltgeist에 오신 것을 환영합니다",
    "언어 선택",
    "커뮤니티에 참여할까요?",
    "공개 이름을 선택하거나 게스트로 계속하세요.",
    "게스트로 계속",
    "이름 등록",
    "뒤로",
    "둘러보기 종료",
  ],
  IT: [
    "Ti diamo il benvenuto su Voltgeist",
    "Scegli la lingua",
    "Entra nella community",
    "Scegli un nome pubblico o continua come ospite.",
    "Continua come ospite",
    "Prenota nome",
    "Indietro",
    "Termina tour",
  ],
  PL: [
    "Witamy w Voltgeist",
    "Wybierz język",
    "Dołączyć do społeczności?",
    "Wybierz publiczną nazwę lub kontynuuj jako gość.",
    "Kontynuuj jako gość",
    "Zarezerwuj nazwę",
    "Wstecz",
    "Zakończ",
  ],
  TR: [
    "Voltgeist’e hoş geldin",
    "Dilini seç",
    "Topluluğa katılmak ister misin?",
    "Herkese açık bir ad seç veya misafir olarak devam et.",
    "Misafir olarak devam et",
    "Adı al",
    "Geri",
    "Turu bitir",
  ],
};
const wrap = (i: number, n: number) => (i + n) % n;
const tasks = [
  [
    "ps5-ctrl-configure-btn",
    "studio",
    "Open Configure Studio to tune this controller.",
  ],
  [
    "ps5-cat-curves",
    "curves",
    "Select Curves to find the stick response graph and drift test.",
  ],
  [
    "ps5-nav-community",
    "community",
    "Rest both sticks before using Measure drift. It takes five seconds. Now open Community.",
  ],
  [
    "community-tab-chat",
    "comm_chat",
    "Open Public Chat. You can read channels as a guest without posting.",
  ],
  [
    "ps5-nav-games",
    "games",
    "Choose a channel on the left to read messages. Select Games to go home.",
  ],
  [
    "",
    "games",
    "Right-click a game to link a profile. Use Ctrl + Alt + O to toggle the HUD while playing.",
  ],
] as const;
function SilverWaves() {
  return (
    <div className="vg-silk" aria-hidden="true">
      {[0, 1, 2].map((k) => (
        <svg key={k} viewBox="0 0 1600 900" preserveAspectRatio="none">
          {Array.from({ length: 42 }, (_, i) => {
            const d =
              "M -80 " +
              (258 + 100 * k + 3 * i) +
              " C " +
              (263 + 7 * i) +
              " " +
              (340 + 210 * k - i * 4) +
              " " +
              (352 + 3 * i) +
              " " +
              (827 - 40 * k + 2 * i) +
              " " +
              (790 + 6 * i) +
              " " +
              (800 - 20 * k + i * 0.7) +
              " S 1330 " +
              (646 + 60 * k - 2 * i) +
              " 1690 " +
              (300 + 140 * k + 4 * i);
            return (
              <path
                key={i}
                d={d}
                fill="none"
                stroke="currentColor"
                strokeWidth={i === 1 ? 1.4 : 0.72}
                opacity={i === 1 ? 0.8 : 0.22 - i * 0.004}
              />
            );
          })}
        </svg>
      ))}
    </div>
  );
}

export function Welcome({
  lang,
  change,
  hasController,
  navigate,
  finish,
  identity,
  onClaim,
  hydrated,
  classic,
}: {
  lang: AppLang;
  change: (l: AppLang) => void;
  hasController: boolean;
  navigate: (s: PS5Section) => void;
  finish: () => void;
  identity: IdentityVaultProfile | null;
  onClaim: (p: IdentityVaultProfile) => void;
  hydrated: boolean;
  classic: boolean;
}) {
  const [step, setStep] = useState(0);
  const [shortTour, setShortTour] = useState(false);
  const [name, setName] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null),
    lock = useRef(false),
    wheel = useRef(0),
    hold = useRef(0);
  const [area, setArea] = useState<DOMRect | null>(null);
  const t = words[lang],
    u = copy[lang],
    langIndex = LANGUAGE_OPTIONS.findIndex((x) => x.code === lang);
  const tour = step >= 2,
    taskIndex = step - 2 + (shortTour ? 2 : 0),
    task = tasks[taskIndex],
    target = task?.[0],
    clean = name.trim().replace(/^@/, "");
  const valid = /^[a-zA-Z0-9_.-]{3,20}$/.test(clean);
  const goto = (i: number) => {
    clearInterval(hold.current);
    setArea(null);
    setError("");
    setStep(i);
  };
  const complete = () => {
    navigate("games");
    finish();
  };
  const move = (n: number) => {
    if (lock.current) return;
    if (step === 0)
      change(
        LANGUAGE_OPTIONS[wrap(langIndex + n, LANGUAGE_OPTIONS.length)].code,
      );
  };
  const back = () => {
    if (lock.current) return;
    if (tour || step===0) complete();
    else if (step) goto(step - 1);
  };
  const run = async (fn: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const start = () => {
    localStorage.setItem("voltgeist_handle_prompt_never_v1", "1");
    setShortTour(!hasController);
    navigate(hasController ? "controllers" : "games");
    goto(2);
  };
  const next = () => {
    if (lock.current) return;
    if (step === 0) return complete();
    if (!tour) return start();
    if (!target) return complete();
    const button = document.querySelector<HTMLButtonElement>(
      '[data-testid="' + target + '"]',
    );
    if (classic) {
      navigate(
        (
          [
            "studio",
            "studio",
            "community",
            "community",
            "games",
          ] as PS5Section[]
        )[taskIndex],
      );
    } else if (button && !button.disabled) {
      button.click();
    } else return;
    goto(step + 1);
  };
  const [picture,setPicture]=useState("");
  const savedFor=useRef<string|null>(null);
  async function acceptWelcomePicture(png:string){
    const profile=claimed??identity;
    setPicture(png);
    savedFor.current=null;
    const updated=await savePicture(profile,png);
    savedFor.current=profile?.uid??"guest";
    if(updated)onClaim(updated);
  }
  const [reading,setReading]=useState(false);
  const [claimed,setClaimed]=useState<IdentityVaultProfile|null>(null);
  const decide = (claim: boolean) =>
    void run(async () => {
      if (claim && !valid)
        throw Error("Use 3–20 letters, numbers, dots, underscores or hyphens.");
      if(reading)return;
      let profile=claimed??identity;
      if (claim && !profile) {
        profile = await backend.communityClaimHandle(clean);
        setClaimed(profile);
        onClaim(profile);
      }
      if(picture && savedFor.current!==(profile?.uid??'guest')){
        try{
          const updated=await savePicture(profile,picture);
          if(updated)onClaim(updated);
        }catch(e){
          setPicture("");
          throw Error("Picture sync failed. Continue and retry from your profile. "+String(e));
        }
      }
      complete();
    });
  const actions = useRef({ next, move, back });
  actions.current = { next, move, back };
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const key = (ev: KeyboardEvent) => {
      ev.stopPropagation();
      if (ev.key === "Escape") {
        ev.preventDefault();
        actions.current.back();
        return;
      }
      if (ev.target instanceof HTMLInputElement) return;
      if (ev.key.startsWith("Arrow")) {
        ev.preventDefault();
        if (el.querySelector(".vg-account")) {
          const buttons = Array.from(
            el.querySelectorAll<HTMLElement>(
              ".vg-account button:enabled,.vg-account input",
            ),
          );
          const n = buttons.indexOf(document.activeElement as HTMLElement);
          if (buttons.length)
            buttons[
              wrap(
                n + (["ArrowUp", "ArrowLeft"].includes(ev.key) ? -1 : 1),
                buttons.length,
              )
            ].focus();
        } else
          actions.current.move(
            ["ArrowUp", "ArrowLeft"].includes(ev.key) ? -1 : 1,
          );
      }
    };
    window.addEventListener("keydown", key, true);
    let last: number[] = [];
    const poll = window.setInterval(() => {
      if (document.hidden || !document.hasFocus()) return;
      const pad = Array.from(navigator.getGamepads?.() ?? []).find(
        (p) => p?.connected,
      );
      if (!pad) {
        last = [];
        return;
      }
      const keys = pad.buttons.flatMap((b, i) => (b.pressed ? [i] : []));
      const edge = (n: number) => keys.includes(n) && !last.includes(n);
      if (edge(1)) actions.current.back();
      else if (edge(0)) {
        if (el.querySelector(".vg-account")) {
          if (document.activeElement instanceof HTMLButtonElement)
            document.activeElement.click();
        } else actions.current.next();
      } else if (edge(12) || edge(13) || edge(14) || edge(15)) {
        const n = edge(12) || edge(14) ? -1 : 1;
        const buttons = Array.from(
          el.querySelectorAll<HTMLButtonElement>(".vg-account button:enabled"),
        );
        if (buttons.length)
          buttons[
            wrap(
              buttons.indexOf(document.activeElement as HTMLButtonElement) + n,
              buttons.length,
            )
          ].focus();
        else actions.current.move(n);
      }
      last = keys;
    }, 60);
    return () => {
      clearInterval(poll);
      clearInterval(hold.current);
      window.removeEventListener("keydown", key, true);
      el.close();
    };
  }, []);
  useEffect(() => {
    dialog.current
      ?.querySelector<HTMLElement>("[data-primary]")
      ?.focus({ preventScroll: true });
    if (!target || classic) return;
    const update = () => {
      const node = document.querySelector<HTMLElement>(
        '[data-testid="' + target + '"]',
      );
      if (!node) return;
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      if (rect.top < 0 || rect.bottom > innerHeight)
        node.scrollIntoView({ block: "center" });
      setArea((prev) =>
        prev &&
        prev.x === rect.x &&
        prev.y === rect.y &&
        prev.width === rect.width &&
        prev.height === rect.height
          ? prev
          : rect,
      );
    };
    update();
    const timer = setInterval(update, 180);
    return () => clearInterval(timer);
  }, [step, target, classic, hydrated]);
  const arrow = (n: number, icon: React.ReactNode) => (
    <button
      type="button"
      className="vg-arrow"
      aria-label={n < 0 ? "Previous" : "Next"}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        clearInterval(hold.current);
        move(n);
        hold.current = window.setInterval(() => actions.current.move(n), 260);
      }}
      onLostPointerCapture={() => clearInterval(hold.current)}
      onPointerCancel={() => clearInterval(hold.current)}
      onClick={(e) => {
        if (!e.detail) move(n);
      }}
    >
      {icon}
    </button>
  );
  return createPortal(
    <dialog
      ref={dialog}
      className={"vg-welcome" + (tour ? " vg-guide" : "")}
      data-scene={step}
      aria-label={u[0]}
      dir={lang === "AR" ? "rtl" : "ltr"}
      onCancel={(e) => e.preventDefault()}
    >
      {!tour ? (
        <>
          <SilverWaves />
          {step > 0 && (
            <button
              className="vg-back"
              disabled={busy||reading}
              onClick={back}
              aria-label={u[6]}
            >
              <ArrowLeft size={26} />
            </button>
          )}
          <div
            className="vg-page"
            key={step}
            onWheel={(e) => {
              if (
                Math.abs(e.deltaY) > 6 &&
                performance.now() - wheel.current > 150
              ) {
                wheel.current = performance.now();
                move(Math.sign(e.deltaY));
              }
            }}
          >
            {step === 0 ? (
              <>
                <h1>{u[0]}</h1>
                <p>{u[1]}</p>
                <div className="vg-wheel">
                  {arrow(-1, <ChevronUp />)}
                  {[-1, 0, 1].map((n) => {
                    const entry =
                      LANGUAGE_OPTIONS[
                        wrap(langIndex + n, LANGUAGE_OPTIONS.length)
                      ];
                    return (
                      <button
                        key={n}
                        className="vg-option"
                        aria-pressed={!n}
                        onClick={() => (n ? move(n) : next())}
                      >
                        <span key={entry.code} dir="auto">
                          {entry.nativeName}
                        </span>
                        {!n && <Check />}
                      </button>
                    );
                  })}
                  {arrow(1, <ChevronDown />)}
                </div>
              </>
            ) : (
              <div className="vg-account">
                <h1>{identity ? "@" + identity.handle : u[2]}</h1>
                {hydrated&&<PictureInput src={picture||identity?.pfp_url||""} busy={busy||reading} reading={setReading} change={acceptWelcomePicture}/>}
                {picture&&<small style={{color:"#d4deeb"}}>{identity||claimed?"Your picture is public on Workshop.":"Claim a handle to share this picture publicly. Skip to keep it on this device."}</small>}
                {!hydrated ? (
                  <p role="status">…</p>
                ) : identity||claimed ? (
                  <button
                    className="vg-next"
                    data-primary
                    disabled={busy||reading}
                    onClick={() => decide(false)}
                  >
                    {t[0]} <ArrowRight />
                  </button>
                ) : (
                  <>
                    {!picture&&<p>{u[3]}</p>}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        decide(true);
                      }}
                    >
                      <label className="vg-field" dir="ltr">
                        @
                        <input
                          data-primary
                          aria-label="Handle"
                          value={name}
                          disabled={busy||reading}
                          autoComplete="off"
                          spellCheck={false}
                          maxLength={21}
                          placeholder="username"
                          onChange={(e) => {
                            setName(e.target.value.replace(/^@/, ""));
                            setError("");
                          }}
                        />
                      </label>
                      <div className="vg-hint" aria-live="polite">
                        {clean && !valid
                          ? "3–20 · A–Z  0–9  _  .  -"
                          : !isTauriRuntime()
                            ? "Preview only · No account will be created"
                            : ""}
                      </div>
                      <button
                        className="vg-next"
                        data-lit={!!clean}
                        type="submit"
                        disabled={busy || reading || !valid}
                      >
                        {busy ? "…" : u[5]} <ArrowRight />
                      </button>
                    </form>
                    <button
                      className="vg-guest"
                      disabled={busy||reading}
                      onClick={() => decide(false)}
                    >
                      {u[4]}
                    </button>
                  </>
                )}
                {error && <small role="alert">{error}</small>}
              </div>
            )}
            {step === 0 && (
              <button data-primary className="vg-next" onClick={next}>
                {t[0]} <ArrowRight />
              </button>
            )}
          </div>
          <div className="vg-dots" dir="ltr">
            {[0, 1].map((n) => (
              <i key={n} aria-current={step === n ? "step" : undefined} />
            ))}
          </div>
        </>
      ) : (
        <>
          {target && area && !classic && (
            <button
              type="button"
              data-testid="tour-spotlight"
              aria-label={tr(lang, task[1])}
              className="vg-spot"
              style={{
                left: area.x - 4,
                top: area.y - 4,
                width: area.width + 8,
                height: area.height + 8,
              }}
              onClick={next}
            />
          )}
          <div
            className={
              "vg-tip" +
              (area && area.bottom > innerHeight * 0.6 ? " vg-tip-top" : "")
            }
            key={step}
            aria-live="polite"
          >
            <div>
              <small>
                {step - 1} / {tasks.length - (shortTour ? 2 : 0)}
              </small>
              <strong>{tr(lang, task[1])}</strong>
              <p>
                {classic || lang !== "EN"
                  ? t[[2, 2, 3, 3, 1, 4][taskIndex]]
                  : shortTour && taskIndex === 2 ? "You can connect a controller later. Open Community to explore the Workshop." : task[2]}
              </p>
            </div>
            {target && (
              <button className="vg-guest" onClick={complete}>
                {u[7]}
              </button>
            )}
            <button
              className="vg-next"
              data-primary
              onClick={next}
              disabled={!!target && !area && !classic}
            >
              {!target ? t[5] : classic ? t[0] : tr(lang, task[1])}{" "}
              <ArrowRight />
            </button>
          </div>
        </>
      )}
    </dialog>,
    document.body,
  );
}
