import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { WagmiProvider } from 'wagmi';
import { wagmiConfig } from './chain/wagmi';
import { Shell } from './components/Shell';
import { PageLoading } from './components/States';
import { ActionsProvider } from './data/actions';
import { useChainClock } from './data/hooks';
import { MarketsPage } from './routes/Markets';
import './styles/fx.css';
import './styles/app.css';

const MarketPage = lazy(() => import('./routes/Market'));
const PortfolioPage = lazy(() => import('./routes/Portfolio'));
const MoneyPage = lazy(() => import('./routes/Money'));
const CreatePage = lazy(() => import('./routes/Create'));
const ResolvePage = lazy(() => import('./routes/Resolve'));
const TeamPage = lazy(() => import('./routes/Team'));
const VerifyPage = lazy(() => import('./routes/Verify'));
const NotFoundPage = lazy(() => import('./routes/NotFound'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false },
  },
});

function ChainClock() {
  useChainClock();
  return null;
}

/**
 * The app itself (everything under /markets and the app routes). Loaded lazily from main.tsx, so the landing page, the
 * design page and the token page never download wagmi, viem or the Zama SDK.
 */
export default function App() {
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <ActionsProvider>
          <ChainClock />
            <Shell>
              <Suspense fallback={<PageLoading />}>
                <Routes>
                  <Route path="/markets" element={<MarketsPage />} />
                  <Route path="/market/:id" element={<MarketPage />} />
                  <Route path="/portfolio" element={<PortfolioPage />} />
                  <Route path="/money" element={<MoneyPage />} />
                  <Route path="/create" element={<CreatePage />} />
                  <Route path="/resolve" element={<ResolvePage />} />
                  <Route path="/team" element={<TeamPage />} />
                  <Route path="/verify" element={<VerifyPage />} />
                  <Route path="*" element={<NotFoundPage />} />
                </Routes>
              </Suspense>
            </Shell>
        </ActionsProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
