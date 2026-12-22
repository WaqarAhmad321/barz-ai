import type { ComponentType } from "react";
import { createBrowserRouter, type RouteObject } from "react-router";
import { guardLoader, landingIntentLoader, prefetchSessionLoader, redirectFrom } from "./guards";
import { AppLoading } from "./routes/app-loading";
import { BareLayout } from "./routes/bare-layout";
import { PageError } from "./routes/page-error";
import { RootErrorPage } from "./routes/root-error-page";
import { RootLayout } from "./routes/root-layout";

function page<Module>(load: () => Promise<Module>, pick: (module: Module) => ComponentType) {
  return {
    lazy: {
      Component: async () => pick(await load()),
    },
  } satisfies Partial<RouteObject>;
}

const tabErrorElement = <PageError area="tab" />;

const studioRoutes: RouteObject[] = [
  {
    index: true,
    loader: ({ params, request }) => redirectFrom(request, `/songs/${params.songId ?? ""}/write`),
  },
  {
    path: "beat",
    errorElement: tabErrorElement,
    ...page(
      () => import("@/features/beats/routes/beat-step-page"),
      (m) => m.BeatStepPage,
    ),
  },
  {
    path: "write",
    errorElement: tabErrorElement,
    ...page(
      () => import("@/features/songs/routes/write-tab-page"),
      (m) => m.WriteTabPage,
    ),
  },
  {
    path: "record",
    errorElement: tabErrorElement,
    children: [
      {
        index: true,
        ...page(
          () => import("@/features/recordings/routes/record-tab-page"),
          (m) => m.RecordTabPage,
        ),
      },
      {
        // The record screen became the booth on the Record step itself.
        path: "new",
        loader: ({ params, request }) =>
          redirectFrom(request, `/songs/${params.songId ?? ""}/record#booth`),
      },
      {
        path: "takes/:takeId",
        ...page(
          () => import("@/features/recordings/routes/take-detail-page"),
          (m) => m.TakeDetailPage,
        ),
      },
      {
        path: "takes/:takeId/edit",
        ...page(
          () => import("@/features/take-editor/routes/take-editor-page"),
          (m) => m.TakeEditorPage,
        ),
      },
      {
        path: "takes/:takeId/analysis",
        ...page(
          () => import("@/features/analysis/routes/take-analysis-page"),
          (m) => m.TakeAnalysisPage,
        ),
      },
      {
        path: "ab",
        ...page(
          () => import("@/features/recordings/routes/ab-listening-page"),
          (m) => m.AbListeningPage,
        ),
      },
      {
        path: "compare",
        ...page(
          () => import("@/features/analysis/routes/take-compare-page"),
          (m) => m.TakeComparePage,
        ),
      },
    ],
  },
  {
    path: "stems",
    errorElement: tabErrorElement,
    ...page(
      () => import("@/features/stems/routes/stems-page"),
      (m) => m.StemsPage,
    ),
  },
  {
    path: "mix",
    errorElement: tabErrorElement,
    ...page(
      () => import("@/features/mix/routes/mix-tab-page"),
      (m) => m.MixTabPage,
    ),
  },
  {
    path: "release",
    errorElement: tabErrorElement,
    ...page(
      () => import("@/features/mix/routes/release-page"),
      (m) => m.ReleasePage,
    ),
  },
  {
    path: "history",
    errorElement: tabErrorElement,
    children: [
      {
        index: true,
        ...page(
          () => import("@/features/songs/routes/history-tab-page"),
          (m) => m.HistoryTabPage,
        ),
      },
      {
        path: "versions/:versionId",
        ...page(
          () => import("@/features/songs/routes/version-page"),
          (m) => m.VersionPage,
        ),
      },
      {
        path: "compare",
        ...page(
          () => import("@/features/songs/routes/history-compare-page"),
          (m) => m.HistoryComparePage,
        ),
      },
    ],
  },
];

const appRoutes: RouteObject[] = [
  {
    index: true,
    ...page(
      () => import("@/features/dashboard/routes/studio-home-page"),
      (m) => m.StudioHomePage,
    ),
  },
  {
    path: "songs/:songId",
    ...page(
      () => import("@/features/studio/routes/studio-layout"),
      (m) => m.StudioLayout,
    ),
    children: studioRoutes,
  },
  {
    path: "ideas",
    ...page(
      () => import("@/features/ideas/routes/ideas-page"),
      (m) => m.IdeasPage,
    ),
  },
  {
    path: "beats",
    ...page(
      () => import("@/features/beats/routes/beat-library-page"),
      (m) => m.BeatLibraryPage,
    ),
  },
  {
    path: "beats/:beatId",
    ...page(
      () => import("@/features/beats/routes/beat-detail-page"),
      (m) => m.BeatDetailPage,
    ),
  },
  {
    path: "profile",
    ...page(
      () => import("@/features/profile/routes/profile-page"),
      (m) => m.ProfilePage,
    ),
  },
  {
    path: "settings",
    ...page(
      () => import("./routes/settings-layout"),
      (m) => m.SettingsLayout,
    ),
    children: [
      { index: true, loader: ({ request }) => redirectFrom(request, "/settings/account") },
      {
        path: "account",
        ...page(
          () => import("@/features/auth/routes/account-settings-page"),
          (m) => m.AccountSettingsPage,
        ),
      },
      {
        path: "sessions",
        ...page(
          () => import("@/features/auth/routes/sessions-settings-page"),
          (m) => m.SessionsSettingsPage,
        ),
      },
      {
        path: "whatsapp",
        ...page(
          () => import("@/features/whatsapp/routes/whatsapp-settings-page"),
          (m) => m.WhatsappSettingsPage,
        ),
      },
      {
        path: "appearance",
        ...page(
          () => import("./routes/appearance-page"),
          (m) => m.AppearancePage,
        ),
      },
    ],
  },
];

export const routes: RouteObject[] = [
  {
    path: "/",
    Component: RootLayout,
    HydrateFallback: AppLoading,
    errorElement: <RootErrorPage />,
    children: [
      {
        Component: BareLayout,
        loader: guardLoader("guest"),
        children: [
          {
            path: "sign-in",
            ...page(
              () => import("@/features/auth/routes/sign-in-page"),
              (m) => m.SignInPage,
            ),
          },
          {
            path: "sign-up",
            loader: landingIntentLoader,
            ...page(
              () => import("@/features/auth/routes/sign-up-page"),
              (m) => m.SignUpPage,
            ),
          },
          {
            path: "forgot-password",
            ...page(
              () => import("@/features/auth/routes/forgot-password-page"),
              (m) => m.ForgotPasswordPage,
            ),
          },
        ],
      },
      {
        Component: BareLayout,
        children: [
          {
            path: "reset-password",
            ...page(
              () => import("@/features/auth/routes/reset-password-page"),
              (m) => m.ResetPasswordPage,
            ),
          },
          {
            path: "verify-email",
            ...page(
              () => import("@/features/auth/routes/verify-email-page"),
              (m) => m.VerifyEmailPage,
            ),
          },
        ],
      },
      {
        Component: BareLayout,
        loader: guardLoader("onboarding"),
        children: [
          {
            path: "onboarding",
            ...page(
              () => import("@/features/profile/routes/onboarding-page"),
              (m) => m.OnboardingPage,
            ),
          },
        ],
      },
      {
        loader: guardLoader("app"),
        ...page(
          () => import("./shell/app-shell"),
          (m) => m.AppShell,
        ),
        children: [{ errorElement: <PageError />, children: appRoutes }],
      },
      {
        path: "credits",
        ...page(
          () => import("./credits/credits-page"),
          (m) => m.CreditsPage,
        ),
      },
      {
        path: "*",
        loader: prefetchSessionLoader(),
        ...page(
          () => import("./routes/not-found-page"),
          (m) => m.NotFoundPage,
        ),
      },
    ],
  },
];

export const router = createBrowserRouter(routes);
