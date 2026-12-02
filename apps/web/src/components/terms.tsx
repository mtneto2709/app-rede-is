import type { TenantTheme } from "@rede-is/theme-tokens";

/**
 * Termos de Uso e Política de Privacidade do cliente (`theme.legal`). Sem
 * `legal` configurado, nada é mostrado e o primeiro acesso não pede aceite.
 */
export type LegalSettings = NonNullable<TenantTheme["legal"]>;

export const TERMS_LABEL = "Termos de Uso e Política de Privacidade";

function TermsAnchor({ legal }: { legal: LegalSettings }) {
  return (
    <a href={legal.termsUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline">
      {TERMS_LABEL}
    </a>
  );
}

/** Caixa de aceite do primeiro acesso. */
export function TermsAcceptance({
  legal,
  accepted,
  onChange,
}: {
  legal: LegalSettings | null;
  accepted: boolean;
  onChange: (value: boolean) => void;
}) {
  if (!legal) return null;
  return (
    <label className="flex items-start gap-3 rounded-2xl bg-surface p-4 text-sm leading-relaxed">
      <input
        type="checkbox"
        checked={accepted}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-primary)]"
      />
      <span>
        Li e aceito os <TermsAnchor legal={legal} />, inclusive o uso dos meus dados de saúde para exibição neste aplicativo.
      </span>
    </label>
  );
}

/** Aviso curto com link, para a tela de login. */
export function TermsNotice({ legal }: { legal: LegalSettings | null | undefined }) {
  if (!legal) return null;
  return (
    <p className="text-center text-xs text-text-secondary">
      Ao entrar, você concorda com os <TermsAnchor legal={legal} />.
    </p>
  );
}
