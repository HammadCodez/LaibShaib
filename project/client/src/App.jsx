import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth, HOME_BY_ROLE } from './context/AuthContext.jsx';
import { Layout } from './components/Layout.jsx';
import { LoadingState } from './components/ui.jsx';
import LoginPage from './pages/LoginPage.jsx';
import RegisterPage from './pages/RegisterPage.jsx';
import CataloguePage from './pages/CataloguePage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';

// Role-specific areas load on demand, so a student never downloads the admin bundle.
const MyBookingsPage = lazy(() => import('./pages/MyBookingsPage.jsx'));
const PassPage = lazy(() => import('./pages/PassPage.jsx'));
const LabDeskPage = lazy(() => import('./pages/LabDeskPage.jsx'));
const AdminPage = lazy(() => import('./pages/AdminPage.jsx'));

function FullPageLoader() {
  return <div className="boot"><LoadingState variant="rows" count={3} label="Starting LabShaib…" /></div>;
}

/** Client-side guard for UX only: the API enforces every role check again on the server. */
function RequireAuth({ roles, children }) {
  const { user, status } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <FullPageLoader />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to={HOME_BY_ROLE[user.role]} replace />;
  return children;
}

function GuestOnly({ children }) {
  const { user, status } = useAuth();
  if (status === 'loading') return <FullPageLoader />;
  if (user) return <Navigate to={HOME_BY_ROLE[user.role]} replace />;
  return children;
}

function Home() {
  const { user } = useAuth();
  return <Navigate to={HOME_BY_ROLE[user.role]} replace />;
}

export default function App() {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <Routes>
        <Route path="/login" element={<GuestOnly><LoginPage /></GuestOnly>} />
        <Route path="/register" element={<GuestOnly><RegisterPage /></GuestOnly>} />
        <Route element={<RequireAuth><Layout /></RequireAuth>}>
          <Route index element={<Home />} />
          <Route path="catalogue" element={<CataloguePage />} />
          <Route path="bookings" element={<RequireAuth roles={['student']}><MyBookingsPage /></RequireAuth>} />
          <Route path="pass/:id" element={<PassPage />} />
          <Route path="lab" element={<RequireAuth roles={['instructor']}><LabDeskPage /></RequireAuth>} />
          <Route path="admin" element={<RequireAuth roles={['superadmin']}><AdminPage /></RequireAuth>} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
