// Demo Edition application shell. Same pages and routes as the original (upstream/src/App.tsx) except:
//   - no Login page: every visitor is the public read-only Viewer (demo/src/db/publicAuth.ts);
//   - no "Add New Well" and no "Settings & Data Management" routes (both only add, import or change data / settings).
// The pages themselves are the original ones, imported unchanged from upstream/.
import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth, usePrefs } from '../../upstream/src/lib/context';
import { Notice, Spinner } from '../../upstream/src/components/ui';
import Layout from './Layout';

const Home = lazy(() => import('../../upstream/src/pages/Home'));
const Simulation = lazy(() => import('../../upstream/src/pages/Simulation'));
const Wells = lazy(() => import('../../upstream/src/pages/Wells'));
const WellDetail = lazy(() => import('../../upstream/src/pages/WellDetail'));
const Problems = lazy(() => import('../../upstream/src/pages/Problems'));
const Compare = lazy(() => import('../../upstream/src/pages/Compare'));
const KpiDashboard = lazy(() => import('../../upstream/src/pages/KpiDashboard'));
const Estimate = lazy(() => import('../../upstream/src/pages/Estimate'));

export default function App() {
  const { status, error, user } = useAuth();
  const { t } = usePrefs();
  if (status === 'loading') return <div className="flex h-full items-center justify-center"><Spinner label={t('Loading the demonstration wells…')} /></div>;
  if (status === 'error' || !user) return <div className="mx-auto max-w-xl p-8"><Notice kind="error"><b>{t('The demo dataset could not be opened.')}</b><br />{error}</Notice></div>;
  return (
    <Layout>
      <Suspense fallback={<Spinner label={t('Loading…')} />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/simulation" element={<Simulation />} />
          <Route path="/wells" element={<Wells />} />
          <Route path="/wells/:id" element={<WellDetail />} />
          <Route path="/problems" element={<Problems />} />
          <Route path="/compare" element={<Compare />} />
          <Route path="/kpi" element={<KpiDashboard />} />
          <Route path="/estimate" element={<Estimate />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </Layout>
  );
}
