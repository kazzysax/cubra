import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { LandingPage } from './site/Landing';

/* The site pages (/, /brand, /token, /docs) are light: no wagmi, viem or Zama SDK. The app loads only on its own routes. */
const BrandPage = lazy(() => import('./site/BrandPage'));
const TokenPage = lazy(() => import('./site/TokenPage'));
const DocsPage = lazy(() => import('./site/DocsPage'));
const App = lazy(() => import('./App'));

export function Root() {
  return (
    <BrowserRouter>
      <Suspense fallback={<div className="site-loading" aria-busy="true" />}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/brand" element={<BrandPage />} />
          <Route path="/token" element={<TokenPage />} />
          <Route path="/docs" element={<DocsPage />} />
          <Route path="/*" element={<App />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
