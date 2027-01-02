import { lazy, Suspense, useEffect, useRef } from "react";
import { Backdrop } from "./components/Backdrop";
import { ButtonLink } from "./components/Button";
import { OpenNestDialog, WalletPicker } from "./components/OpenNest";
import { EmptyState } from "./components/parts";
import { Loading } from "./components/Qelvin";
import { Footer, Header, Rail, TabBar } from "./components/Shell";
import { ToastRegion } from "./components/Toasts";
import { Home } from "./pages/Home";
import { useRoute, type Route } from "./router";

const CollectionPage = lazy(() => import("./pages/Collection").then((m) => ({ default: m.CollectionPage })));
const BrowsePage = lazy(() => import("./pages/Browse").then((m) => ({ default: m.BrowsePage })));
const ItemPage = lazy(() => import("./pages/Item").then((m) => ({ default: m.ItemPage })));
const ProfilePage = lazy(() => import("./pages/Profile").then((m) => ({ default: m.ProfilePage })));
const NestPage = lazy(() => import("./pages/Nest").then((m) => ({ default: m.NestPage })));
const CreatePage = lazy(() => import("./pages/Create").then((m) => ({ default: m.CreatePage })));
const HeistPage = lazy(() => import("./pages/Heist").then((m) => ({ default: m.HeistPage })));
const StatsPage = lazy(() => import("./pages/Stats").then((m) => ({ default: m.StatsPage })));
const CheckPage = lazy(() => import("./pages/Check").then((m) => ({ default: m.CheckPage })));

const TITLES: Record<Route["page"], string> = {
  explore: "Quantum-protected NFTs on X Layer", collections: "Collections", drops: "Drops", activity: "Activity", collection: "Collection", item: "NFT", create: "Launch a collection", nest: "My Nest", profile: "Account",
  heist: "Steal this penguin", stats: "What other people did here", check: "Is my wallet quantum-safe?", notfound: "Not found",
};

export function App() {
  const r = useRoute();
  const key = r.page === "collection" || r.page === "profile" ? r.address : r.page === "item" ? `${r.address}/${r.id}` : r.page;
  useEffect(() => { document.title = r.page === "explore" ? `Qwaddle: ${TITLES.explore}` : `${TITLES[r.page]} · Qwaddle`; }, [r.page]);
  // A new page starts at its top for keyboards and screen readers too.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else document.getElementById("main")?.focus({ preventScroll: true });
  }, [key]);
  return (
    <div className="app">
      <Backdrop />
      <a className="skip-link" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }}>Skip to content</a>
      <Header route={r} />
      <Rail route={r} />
      <main id="main" className="main" tabIndex={-1}>
        <Suspense fallback={<div className="page"><Loading /></div>}>
          <div key={key} className="page-in">
            {r.page === "explore" && <Home />}
            {(r.page === "collections" || r.page === "drops" || r.page === "activity") && <BrowsePage view={r.page} />}
            {r.page === "collection" && <CollectionPage address={r.address} />}
            {r.page === "item" && <ItemPage address={r.address} id={r.id} />}
            {r.page === "profile" && <ProfilePage address={r.address} />}
            {r.page === "nest" && <NestPage />}
            {r.page === "create" && <CreatePage />}
            {r.page === "heist" && <HeistPage />}
            {r.page === "stats" && <StatsPage />}
            {r.page === "check" && <CheckPage address={r.address} />}
            {r.page === "notfound" && <div className="page"><EmptyState as="h1" title="Nothing here" pose="think" action={<ButtonLink to="/" variant="primary">Back to Discover</ButtonLink>}>Qelvin looked everywhere.</EmptyState></div>}
          </div>
        </Suspense>
      </main>
      <Footer />
      <TabBar route={r} />
      <OpenNestDialog />
      <WalletPicker />
      <ToastRegion />
    </div>
  );
}
