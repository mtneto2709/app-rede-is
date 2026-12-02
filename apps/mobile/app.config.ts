import type { ExpoConfig, ConfigContext } from "expo/config";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
// Import direto do submódulo (não do barrel "@rede-is/theme-tokens") porque
// o carregador de config do Expo executa este arquivo com a resolução ESM
// nativa do Node, que — ao contrário do Metro (bundler do app em si) e do
// tsc/ts-node-dev usados no resto do monorepo — exige extensão de arquivo
// explícita em imports relativos. O barrel (`src/index.ts`) reexporta
// `./schema` sem extensão, o que quebra só nesse carregamento específico.
import { TenantTheme } from "@rede-is/theme-tokens/src/schema.ts";

/**
 * White-label em tempo de build: cada compilação (`eas build --profile
 * <cliente>`, ver eas.json) define EXPO_PUBLIC_TENANT_SLUG e este arquivo
 * lê `clients/<slug>/theme.json` para gerar nome do app, ícone, splash,
 * bundle id/package e o tema injetado em `extra.theme` (lido em runtime por
 * `src/theme/ThemeProvider.tsx` via `expo-constants`).
 *
 * Cada cliente publica seu próprio binário na loja da própria conta — não
 * há seleção de tenant dentro do app em runtime.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const slug = process.env.EXPO_PUBLIC_TENANT_SLUG ?? "demo";
  const clientsDir = join(__dirname, "..", "..", "clients");
  const raw = JSON.parse(readFileSync(join(clientsDir, slug, "theme.json"), "utf-8"));
  const theme = TenantTheme.parse(raw);

  // `branding.iconUrl`/`splashUrl` são caminhos de URL pro servidor web
  // (ex. "/clients/demo/icon.png", resolvido contra o domínio do tenant em
  // `extra.theme`, usado em runtime) — NÃO são caminhos de arquivo. Pros
  // campos nativos do Expo (icon/splash/adaptiveIcon), que exigem um
  // arquivo de verdade no disco pra gerar os ícones durante o prebuild,
  // resolve pelo nome do arquivo dentro de `clients/<slug>/` (mesmo
  // diretório de onde veio o theme.json). Usar a URL direto quebrava o
  // build: o "/" inicial fazia o Node tratar como raiz do sistema de
  // arquivos ("/clients/demo/icon.png" literal), nunca encontrando o
  // arquivo real — BUG REAL reproduzido via `expo prebuild` local
  // ("ENOENT: no such file or directory, open '/clients/demo/icon.png'").
  const iconPath = join(clientsDir, slug, basename(theme.branding.iconUrl));
  const splashPath = join(clientsDir, slug, basename(theme.branding.splashUrl));

  writeTenantAssetsModule(clientsDir, slug, basename(theme.branding.splashUrl), basename(theme.branding.logoLightUrl), [
    theme.branding.iconUrl,
    ...theme.cards.flatMap((card) => [card.frontImageUrl, card.backImageUrl]),
  ]);

  return {
    ...config,
    name: theme.branding.appName,
    slug: `rede-is-${theme.slug}`,
    scheme: `redeis-${theme.slug}`,
    // Nome de versão visto na loja. Precisa ser maior que o do app que já
    // está publicado no pacote com.sotech.zerafila.zerafila (Zera Fila, 1.0.5).
    // O versionCode é controlado pelo EAS (appVersionSource "remote").
    version: "2.0.0",
    orientation: "portrait",
    icon: iconPath,
    // SDK 57 removeu `splash` do topo do config — vira config do plugin
    // `expo-splash-screen` (precisa estar em "dependencies", não só no
    // `expo` em si).
    plugins: [
      "expo-secure-store",
      // Splash nativa: cor da marca + ícone do app no centro (é o que o
      // Android 12+ mostra de qualquer forma). A arte do cliente é de tela
      // cheia e, como imagem central, ficaria minúscula; ela aparece logo em
      // seguida na splash do próprio app (src/components/app-splash.tsx).
      // A imagem é obrigatória: sem ela o plugin referencia
      // drawable/splashscreen_logo sem gerá-lo e o Gradle falha
      // (processReleaseResources).
      [
        "expo-splash-screen",
        {
          backgroundColor: theme.colors.primary,
          image: iconPath,
          imageWidth: 120,
          resizeMode: "contain",
        },
      ],
    ],
    ios: {
      bundleIdentifier: theme.mobile.iosBundleId,
      supportsTablet: false,
      infoPlist: {
        NSFaceIDUsageDescription: "Usado para autenticar seu acesso de forma rápida e segura.",
      },
    },
    android: {
      package: theme.mobile.androidPackage,
      // App de saúde: não copiar dados do app para o backup na nuvem do Google.
      allowBackup: false,
      // Permissões que o Expo inclui por padrão e o app não usa. Sem elas a
      // Play não pede justificativa (armazenamento / sobrepor outros apps).
      blockedPermissions: [
        "android.permission.SYSTEM_ALERT_WINDOW",
        "android.permission.READ_EXTERNAL_STORAGE",
        "android.permission.WRITE_EXTERNAL_STORAGE",
      ],
      adaptiveIcon: {
        foregroundImage: iconPath,
        backgroundColor: theme.colors.background,
      },
    },
    extra: {
      theme,
      apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? "http://localhost:3000",
      eas: theme.mobile.easProjectId ? { projectId: theme.mobile.easProjectId } : undefined,
    },
  };
};

/**
 * Gera `src/generated/tenant-assets.ts` com `require()` estático das imagens
 * do cliente (o Metro só empacota imagens referenciadas por `require` com
 * caminho literal, então não dá pra montar o caminho em runtime a partir do
 * slug). Roda sempre que o config é avaliado (`expo start`, `eas build`,
 * `expo prebuild`), então o arquivo acompanha o EXPO_PUBLIC_TENANT_SLUG.
 *
 * A logo na web é SVG; no app usamos um PNG irmão com o mesmo nome
 * (`logo-light.svg` -> `logo-light.png`). Sem o PNG, a tela de login mostra
 * só o nome do app.
 *
 * `bundledImages` mapeia caminhos da web do theme.json (ex. as imagens dos
 * cartões, "/clients/<slug>/cards/sus-front.png") para a imagem embutida no
 * app — esses caminhos são relativos ao portal web e não abrem no app.
 * URLs absolutas (https://...) ficam de fora e continuam sendo baixadas.
 */
function writeTenantAssetsModule(
  clientsDir: string,
  slug: string,
  splashFile: string,
  logoFile: string,
  webImagePaths: Array<string | undefined | null>,
) {
  const outDir = join(__dirname, "src", "generated");
  const rel = (file: string) => `../../../../clients/${slug}/${file}`;
  const logoPng = logoFile.replace(/\.svg$/i, ".png");
  const hasLogo = existsSync(join(clientsDir, slug, logoPng));

  const prefix = `/clients/${slug}/`;
  const bundled = [...new Set(webImagePaths)]
    .filter((url): url is string => !!url && url.startsWith(prefix))
    .map((url) => ({ url, file: url.slice(prefix.length) }))
    .filter(({ file }) => existsSync(join(clientsDir, slug, file)));

  // O Android compila as imagens embutidas como recurso e recusa um arquivo
  // cujo conteúdo não bate com a extensão (ex.: JPEG ou WebP salvo como
  // ".png" — o navegador aceita, o AAPT não). Falha aqui, com o nome do
  // arquivo, em vez de minutos depois no Gradle ("file failed to compile").
  assertImageFormatsMatchExtension(join(clientsDir, slug), [
    splashFile,
    ...(hasLogo ? [logoPng] : []),
    ...bundled.map(({ file }) => file),
  ]);

  const content = [
    "// Arquivo gerado por app.config.ts — não editar nem versionar.",
    `// Cliente: ${slug}`,
    "/* eslint-disable */",
    `export const splashImage = require(${JSON.stringify(rel(splashFile))});`,
    `export const logoImage: number | null = ${hasLogo ? `require(${JSON.stringify(rel(logoPng))})` : "null"};`,
    "export const bundledImages: Record<string, number> = {",
    ...bundled.map(({ url, file }) => `  ${JSON.stringify(url)}: require(${JSON.stringify(rel(file))}),`),
    "};",
    "",
  ].join("\n");

  const outFile = join(outDir, "tenant-assets.ts");
  // Só reescreve se mudou, pra não disparar recarga do Metro à toa.
  if (existsSync(outFile) && readFileSync(outFile, "utf-8") === content) return;
  mkdirSync(outDir, { recursive: true });
  writeFileSync(outFile, content);
}

/** Formato real da imagem pelos primeiros bytes (assinatura do arquivo). */
function detectImageFormat(path: string): "png" | "jpg" | "webp" | "gif" | "unknown" {
  const b = readFileSync(path).subarray(0, 12);
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "webp";
  if (b.toString("ascii", 0, 3) === "GIF") return "gif";
  return "unknown";
}

function assertImageFormatsMatchExtension(dir: string, files: string[]) {
  const wrong = files
    .map((file) => {
      const ext = file.split(".").pop()?.toLowerCase().replace("jpeg", "jpg");
      const real = detectImageFormat(join(dir, file));
      return ext && real !== "unknown" && real !== ext ? `${file} (é ${real.toUpperCase()}, não ${ext.toUpperCase()})` : null;
    })
    .filter((x): x is string => x !== null);
  if (wrong.length === 0) return;
  const message =
    `Imagens do cliente com formato diferente da extensão em ${dir}: ${wrong.join("; ")}. ` +
    "Converta para o formato da extensão (o Android não compila o recurso).";
  // No build do EAS interrompe logo (o Gradle falharia minutos depois). No
  // uso local (expo start) só avisa, para não derrubar um servidor de
  // desenvolvimento que esteja no ar com imagens desse tipo.
  if (process.env.EAS_BUILD === "true") throw new Error(message);
  console.warn(`[aviso] ${message}`);
}
