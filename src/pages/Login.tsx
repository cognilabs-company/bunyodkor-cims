import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { authService } from "@/services/api.service";
import { useAuthStore } from "@/store/authStore";
import { useThemeStore } from "@/store/themeStore";
import { getFirstAccessibleRoute } from "@/lib/auth-routing";
import { formatFullName } from "@/lib/name-utils";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { motion, AnimatePresence } from "framer-motion";
import {
  LogIn,
  Mail,
  Lock,
  GraduationCap,
  Eye,
  EyeOff,
  Moon,
  Sun,
  Flag,
  MousePointer2,
} from "lucide-react";
import toast from "react-hot-toast";

import { useLanguageStore } from "@/store/languageStore";
import type { CurrentUserResponse, LoginRequest } from "@/types/api";
import type { StadiumScene } from "./login/stadium-scene";
import "./login/login.css";

type SceneMode = "loading" | "3d" | "fallback";

const prefersReduced = () =>
  typeof window !== "undefined" &&
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

const hasWebGL = () => {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
};

/** Resolves after `ms` at the latest, so a stuck animation never blocks login. */
const atMost = (p: Promise<void> | undefined, ms: number) =>
  Promise.race([p ?? Promise.resolve(), new Promise<void>((r) => setTimeout(r, ms))]);

export default function Login() {
  const { t } = useLanguageStore();
  const navigate = useNavigate();
  const setAuth = useAuthStore((state) => state.setAuth);
  const { isDarkMode, toggleDarkMode } = useThemeStore();
  const [showPassword, setShowPassword] = useState(false);
  const [sceneMode, setSceneMode] = useState<SceneMode>("loading");
  const [result, setResult] = useState<"goal" | "offside" | null>(null);
  const [score, setScore] = useState(0);
  const [shake, setShake] = useState(0);
  const [offsideText, setOffsideText] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<StadiumScene | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<LoginRequest>();

  // --- 3D scene (lazy chunk) -------------------------------------------------
  useEffect(() => {
    let disposed = false;
    const canvas = canvasRef.current;
    if (!canvas || !hasWebGL()) {
      setSceneMode("fallback");
      return;
    }
    import("./login/stadium-scene")
      .then(({ createStadiumScene }) => {
        if (disposed) return;
        const scene = createStadiumScene(canvas, {
          dark: useThemeStore.getState().isDarkMode,
          reduced: prefersReduced(),
          mobile: window.innerWidth < 768,
          onLowFps: () => {
            sceneRef.current?.dispose();
            sceneRef.current = null;
            setSceneMode("fallback");
          },
        });
        if (!scene) {
          setSceneMode("fallback");
          return;
        }
        sceneRef.current = scene;
        setSceneMode("3d");
      })
      .catch(() => setSceneMode("fallback"));
    return () => {
      disposed = true;
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    sceneRef.current?.setTheme(isDarkMode);
  }, [isDarkMode, sceneMode]);

  // typing fills the crowd's excitement
  const login = watch("phone_or_email") || "";
  const password = watch("password") || "";
  useEffect(() => {
    sceneRef.current?.setCharge(
      Math.min(1, (login.length + password.length) / 22),
    );
  }, [login, password]);

  const loginMutation = useMutation({
    mutationFn: async (data: LoginRequest) => {
      // 1. Login to get the token
      const tokenResponse = await authService.login(data);
      const token = tokenResponse.access_token;
      const refreshToken = tokenResponse.refresh_token;

      // 2. Get User Info using the new token
      const userRes = await apiClient.get<CurrentUserResponse>("/auth/me", {
        headers: { Authorization: `Bearer ${token}` },
      });

      return {
        token,
        refreshToken,
        user: userRes.data.user,
        permissions: userRes.data.permissions,
        isReadOnly: Boolean(userRes.data.is_read_only),
      };
    },
    onMutate: () => {
      setResult(null);
      sceneRef.current?.prepareShot();
    },
    onSuccess: async (data) => {
      // Goal! Short celebration (at most ~1.3 s), then into the app.
      setScore((s) => s + 1);
      setResult("goal");
      await atMost(sceneRef.current?.goal(), 1300);
      setAuth(
        data.token,
        data.refreshToken,
        data.user,
        data.permissions,
        data.isReadOnly,
      );
      toast.success(
        `${t("welcomeBack")}, ${formatFullName(data.user.full_name) || data.user.full_name}!`,
        { icon: "⚽", duration: 3000 },
      );
      navigate(getFirstAccessibleRoute(data.user, data.permissions), {
        replace: true,
      });
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    onError: (error: any) => {
      const detail = error.response?.data?.detail;
      // The API client's interceptor already shows the error toast.
      setOffsideText(
        typeof detail === "string" && detail ? detail : t("loginOffsideHint"),
      );
      setResult("offside");
      setShake((n) => n + 1);
      void sceneRef.current?.miss();
      window.setTimeout(() => setResult((r) => (r === "offside" ? null : r)), 2200);
    },
  });

  const onSubmit = (data: LoginRequest) => {
    loginMutation.mutate(data);
  };

  const busy = loginMutation.isPending || result === "goal";

  return (
    <div
      className={cn("lg-root", isDarkMode ? "lg-dark" : "lg-light")}
      data-scene={sceneMode}
      onFocusCapture={(e) => {
        const id = (e.target as HTMLElement).id;
        sceneRef.current?.setFocus(
          id === "password" ? "password" : id === "phone_or_email" ? "user" : "none",
        );
      }}
      onBlurCapture={() => sceneRef.current?.setFocus("none")}
    >
      {/* First paint, no-WebGL and slow-device background */}
      <div className="lg-fallback" aria-hidden="true">
        <div className="lg-fallback-pitch" />
      </div>
      <canvas ref={canvasRef} className="lg-canvas" aria-hidden="true" />
      <div className="lg-vignette" aria-hidden="true" />

      {/* Top bar */}
      <div className="lg-topbar">
        <div className="lg-brand">
          <img src="/logo.png" alt="" className="lg-brand-logo" />
          <span>Bunyodkor</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="lg-chip"
            onClick={toggleDarkMode}
            aria-label={isDarkMode ? t("lightMode") : t("darkMode")}
            title={isDarkMode ? t("lightMode") : t("darkMode")}
          >
            {isDarkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <a
            href="https://bunyodkora.cognilabs.org/"
            target="_blank"
            rel="noopener noreferrer"
            className="lg-chip"
          >
            <GraduationCap className="w-4 h-4" />
            <span className="hidden sm:inline">{t("goToGroupA")}</span>
          </a>
        </div>
      </div>

      <div className="lg-layout">
        {/* Hero */}
        <motion.div
          className="lg-hero"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.9, duration: 0.6 }}
        >
          <p className="lg-kicker">
            <span className="lg-kicker-dot" />
            {t("loginKicker")}
          </p>
          <h1 className="lg-headline">{t("loginHeadline")}</h1>
          <p className="lg-sub">{t("loginSubtitle")}</p>

          <div className="lg-scoreboard" aria-live="polite">
            <div className="lg-team">
              <img src="/logo.png" alt="" />
              <span>{t("loginHome")}</span>
            </div>
            <div className="lg-score">
              <AnimatePresence mode="popLayout">
                <motion.span
                  key={score}
                  initial={{ y: -18, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: 18, opacity: 0 }}
                >
                  {score}
                </motion.span>
              </AnimatePresence>
              <span className="lg-score-sep">:</span>
              <span>0</span>
            </div>
            <div className="lg-team lg-team-away">
              <span>{t("loginGuest")}</span>
            </div>
          </div>
        </motion.div>

        {/* Card */}
        <motion.div
          className="lg-card-wrap"
          initial={{ opacity: 0, y: 24, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ delay: 0.5, duration: 0.6, ease: [0.22, 0.8, 0.24, 1] }}
        >
          <motion.div
            key={shake}
            className="lg-card"
            animate={shake ? { x: [0, -12, 10, -8, 6, -3, 0] } : undefined}
            transition={{ duration: 0.5 }}
          >
            <div className="lg-card-head">
              <div className="lg-crest">
                <img src="/logo.png" alt="Bunyodkor" />
              </div>
              <h2 className="lg-title">{t("systemName")}</h2>
              <p className="lg-desc">{t("systemDescription")}</p>
            </div>

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              <div className="space-y-2">
                <Label htmlFor="phone_or_email" className="lg-label">
                  {t("emailOrPhone")}
                </Label>
                <div className="relative">
                  <Mail className="lg-field-icon" />
                  <Input
                    id="phone_or_email"
                    autoComplete="username"
                    placeholder={t("emailOrPhonePlaceholder")}
                    className="lg-input pl-10 h-12"
                    {...register("phone_or_email", {
                      required: t("emailOrPhoneRequired"),
                    })}
                  />
                </div>
                {errors.phone_or_email && (
                  <motion.p
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="lg-error"
                  >
                    {errors.phone_or_email.message}
                  </motion.p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="password" className="lg-label">
                  {t("password")}
                </Label>
                <div className="relative">
                  <Lock className="lg-field-icon" />
                  <Input
                    id="password"
                    autoComplete="current-password"
                    type={showPassword ? "text" : "password"}
                    placeholder="••••••••"
                    className="lg-input pl-10 pr-11 h-12"
                    {...register("password", {
                      required: t("passwordRequired"),
                      minLength: {
                        value: 6,
                        message: t("passwordMinLength"),
                      },
                    })}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="lg-eye"
                    aria-label={showPassword ? t("hidePassword") : t("showPassword")}
                    title={showPassword ? t("hidePassword") : t("showPassword")}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {errors.password && (
                  <motion.p
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="lg-error"
                  >
                    {errors.password.message}
                  </motion.p>
                )}
              </div>

              <button type="submit" className="lg-submit" disabled={busy}>
                <span className="lg-submit-shine" aria-hidden="true" />
                {loginMutation.isPending ? (
                  <span className="flex items-center gap-2">
                    <span className="lg-spin-ball" aria-hidden="true" />
                    {t("loggingIn")}
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    <LogIn className="w-4 h-4" />
                    {t("login")}
                  </span>
                )}
              </button>
            </form>

            <div className="lg-card-foot">
              <p>{t("copyright")}</p>
              <p>
                {t("poweredBy")}{" "}
                <a href="https://www.cognilabs.org/uz" target="_blank" rel="noopener noreferrer">
                  Cognilabs
                </a>
              </p>
            </div>
          </motion.div>
        </motion.div>
      </div>

      {sceneMode === "3d" && (
        <p className="lg-hint">
          <MousePointer2 className="w-3.5 h-3.5" />
          {t("loginHint")}
        </p>
      )}

      {/* Result overlay */}
      <AnimatePresence>
        {result === "goal" && (
          <motion.div
            key="goal"
            className="lg-goal"
            initial={{ opacity: 0, scale: 0.4, rotate: -8 }}
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            exit={{ opacity: 0, scale: 1.3 }}
            transition={{ type: "spring", stiffness: 260, damping: 14, delay: 0.35 }}
            aria-live="assertive"
          >
            {t("loginGoal")}
          </motion.div>
        )}
        {result === "offside" && (
          <motion.div
            key="offside"
            className="lg-offside"
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            role="alert"
          >
            <Flag className="lg-flag" />
            <div>
              <strong>{t("loginOffside")}</strong>
              <span>{offsideText || t("loginOffsideHint")}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
