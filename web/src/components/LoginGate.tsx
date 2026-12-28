/**
 * @module web/src/components/LoginGate
 * Lazy-loaded single-owner sign-in screen (intentionally has zero account signup).
 * Shown only when authentication is enabled on the server.
 */

import { useState, type FormEvent } from "react";
import { api, ApiError } from "../api";
import { SUPPORTED_LOCALES, useI18n, type Locale } from "../i18n";
import { IconChevronDown, IconEye, IconEyeOff, IconLock } from "./Icons";

interface LoginGateProps {
  configured: boolean;
  onAuthenticated: (username: string) => void;
}

export default function LoginGate({ configured, onAuthenticated }: LoginGateProps) {
  const { locale, setLocale, t } = useI18n();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(
    configured ? null : t("auth.notConfigured"),
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!configured || submitting) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await api.login(username.trim(), password);
      onAuthenticated(res.username ?? username.trim());
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "RATE_LIMITED") {
          const minutes = Math.max(1, Math.ceil((err.retryAfterSec ?? 60) / 60));
          setErrorMsg(t("auth.rateLimited", { minutes }));
        } else if (err.code === "AUTH_NOT_CONFIGURED") {
          setErrorMsg(t("auth.notConfigured"));
        } else if (err.code === "INVALID_CREDENTIALS" || err.status === 401) {
          setErrorMsg(t("auth.invalidCredentials"));
        } else {
          setErrorMsg(err.message || t("common.errorGeneric"));
        }
      } else {
        setErrorMsg(err instanceof Error ? err.message : t("common.errorGeneric"));
      }
      setSubmitting(false);
    }
  };

  return (
    <div className="login-gate">
      <div className="profile-gate__lang">
        <select
          id="login-gate-lang"
          name="locale"
          className="profile-gate__lang-select"
          aria-label={t("common.interfaceLanguage")}
          value={locale}
          onChange={(e) => setLocale(e.target.value as Locale)}
        >
          {SUPPORTED_LOCALES.map((loc) => (
            <option key={loc.code} value={loc.code}>
              {loc.label}
            </option>
          ))}
        </select>
        <IconChevronDown size={14} />
      </div>

      <div className="login-card">
        <div className="login-card__header">
          <div className="profile-gate__logo login-card__wordmark">CINEVAULT</div>
          <div className="login-card__badge" aria-hidden="true">
            <IconLock size={20} />
          </div>
          <h1 className="login-card__title">{t("auth.title")}</h1>
          <p className="login-card__subtitle">{t("auth.subtitle")}</p>
        </div>

        <form className="login-form" onSubmit={(e) => void handleSubmit(e)}>
          <div className="field">
            <label htmlFor="login-username">{t("auth.username")}</label>
            <input
              id="login-username"
              name="username"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              disabled={!configured || submitting}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={t("auth.usernamePlaceholder")}
            />
          </div>

          <div className="field">
            <label htmlFor="login-password">{t("auth.password")}</label>
            <div className="login-password-wrap">
              <input
                id="login-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                disabled={!configured || submitting}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t("auth.passwordPlaceholder")}
              />
              <button
                type="button"
                className="login-password-toggle"
                aria-label={showPassword ? t("auth.hidePassword") : t("auth.showPassword")}
                onClick={() => setShowPassword((prev) => !prev)}
                disabled={!configured}
              >
                {showPassword ? <IconEyeOff size={18} /> : <IconEye size={18} />}
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="login-error" role="alert">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            className="btn btn--accent login-submit"
            disabled={!configured || submitting || !username.trim() || !password}
          >
            {submitting ? t("auth.signingIn") : t("auth.signIn")}
          </button>
        </form>
      </div>
    </div>
  );
}
