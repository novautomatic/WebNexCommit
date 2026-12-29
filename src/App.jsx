import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Routes, Route, Link, Navigate, useLocation } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { HelmetProvider } from 'react-helmet-async';
import { Menu, X } from 'lucide-react';
import Home from './pages/Home';
import { BlogList } from './pages/blog/BlogList';
import { BlogPost } from './pages/blog/BlogPost';
const Admin = lazy(() => import('./pages/Admin'));
const MiTienda = lazy(() => import('./pages/creador/tienda/MiTienda'));
const ConfirmarDatos = lazy(() => import('./pages/ConfirmarDatos'));
const MiEspacio = lazy(() => import('./pages/portal/MiEspacio'));
const Resena = lazy(() => import('./pages/Resena'));
const GuardarClave = lazy(() => import('./pages/GuardarClave'));
import Login from './pages/Login';
import ResetPassword from './pages/ResetPassword';
import Privacy from './pages/Privacy';
import Terms from './pages/Terms';
import ServicesIndex from './pages/ServicesIndex';
import Services from './pages/Services';
import { AuthProvider } from './components/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import { BrandLogo } from './components/Brand';
import SiteMeta from './components/SiteMeta';
import AdLanding from './pages/AdLanding';
import CreaTuWeb from './pages/CreaTuWeb';
import Precios from './pages/Precios';
import CreceEnGoogle from './pages/CreceEnGoogle';
import { ContactDock, WhatsAppLink } from './components/ContactButtons';
import { IrACotizar } from './components/Conversion';
import { RESPONSABLE } from './config/legal';
import { captureAdClick, GOOGLE_ADS, PHONE_DISPLAY } from './config/contact';
import { getAdLanding } from './data/ADS_LANDINGS';
import { queryClient } from './lib/queryClient';

/** Every navigation starts at the top of the new page (or at its #anchor). */
function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      const el = document.getElementById(hash.slice(1));
      if (el) {
        el.scrollIntoView();
        return;
      }
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [pathname, hash]);
  return null;
}

// Run before the first render so every WhatsApp link already carries the [Google] tag.
captureAdClick();
const GA_MEASUREMENT_ID = 'G-FBHZGW2YB7';
// Pages whose query string carries personal tokens (portal links, consent links):
// GA only gets the path, never the token.
const RUTAS_CON_TOKEN = new Set(['/mi-espacio', '/confirmar-datos', '/resena']);

function App() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();
  // /mi-tienda (panel de las tiendas del Creador) y /mi-espacio (portal de clientes)
  // también van sin el menú del sitio.
  const isAdmin = location.pathname.startsWith('/admin') || ['/mi-tienda', '/mi-espacio', '/guardar-clave'].includes(location.pathname);
  const hideDock = isAdmin || location.pathname === '/login';
  const lpMatch = location.pathname.match(/^\/lp\/([^/]+)/);
  const dockTopic = lpMatch ? getAdLanding(lpMatch[1])?.topic : undefined;

  // Load the Google Ads tag (once).
  useEffect(() => {
    if (GOOGLE_ADS.conversionId && typeof window.gtag === 'function') {
      window.gtag('config', GOOGLE_ADS.conversionId);
    }
  }, []);

  useEffect(() => {
    if (typeof window.gtag !== 'function') return;
    // page_location completo (no page_path): con page_path + query, gtag volvía a pegar la query
    // y GA4 registraba "/lp/x?a=1?a=1", partiendo una misma página en varias filas.
    window.gtag('config', GA_MEASUREMENT_ID, {
      page_location: window.location.origin + location.pathname + (RUTAS_CON_TOKEN.has(location.pathname) ? '' : location.search),
    });
  }, [location.pathname, location.search]);

  return (
    <HelmetProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <SiteMeta />
          <ScrollToTop />
          <div className={`${isAdmin ? '' : 'app-shell pb-24 md:pb-0'} w-full min-h-screen`}>
        {!isAdmin && (<>
          <nav
            className="fixed top-0 left-0 w-full z-50 flex justify-between items-center px-6 md:px-8 py-5 border-b"
            style={{
              backgroundColor: 'rgba(5, 20, 34, 0.72)',
              borderColor: 'rgba(119, 165, 210, 0.12)',
              backdropFilter: 'blur(18px)',
              WebkitBackdropFilter: 'blur(18px)',
            }}
          >
            <Link to="/" aria-label="Ir al inicio">
              <BrandLogo />
            </Link>

            {/* Desktop Menu */}
            <div className="hidden md:flex items-center gap-8 text-sm font-medium text-brand-muted">
              <Link to="/servicios" className="hover:text-white transition-colors duration-200">
                Servicios
              </Link>
              <Link to="/precios" className="hover:text-white transition-colors duration-200">
                Precios
              </Link>
              <Link to="/blog" className="hover:text-white transition-colors duration-200">
                Blog
              </Link>
              <Link to="/crea-tu-web" className="text-[#67c8f3] hover:text-white transition-colors duration-200">
                Crea tu web gratis
              </Link>
              <WhatsAppLink
                  placement="nav"
                  className="hover:text-white transition-colors duration-200"
              >
                WhatsApp
              </WhatsAppLink>
              <IrACotizar
                placement="nav"
                className="rounded-full px-4 py-2 font-bold text-white bg-[#248bde] hover:bg-[#2f9bf0] transition-colors duration-200"
              >
                Cotizar
              </IrACotizar>
            </div>

            {/* Mobile: Cotizar always visible + menu button */}
            <div className="md:hidden flex items-center gap-3">
            <IrACotizar
              placement="nav_mobile"
              className="rounded-full px-3.5 py-1.5 text-sm font-bold text-white bg-[#248bde]"
            >
              Cotizar
            </IrACotizar>
            <button
              className="md:hidden text-white"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label="Toggle menu"
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
            </div>
          </nav>

          {/* Mobile Menu Dropdown */}
          {mobileMenuOpen && (
            <div
              className="fixed top-20 left-0 w-full z-40 md:hidden"
              style={{
                backgroundColor: 'rgba(5, 20, 34, 0.95)',
                backdropFilter: 'blur(18px)',
                WebkitBackdropFilter: 'blur(18px)',
                borderBottom: '1px solid rgba(119, 165, 210, 0.12)',
              }}
            >
              <div className="container py-4 flex flex-col gap-4">
                <Link
                  to="/servicios"
                  className="text-white text-sm font-medium py-2 hover:text-brand-light transition-colors"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  Servicios
                </Link>
                <Link
                  to="/precios"
                  className="text-white text-sm font-medium py-2 hover:text-brand-light transition-colors"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  Precios
                </Link>
                <Link
                  to="/blog"
                  className="text-white text-sm font-medium py-2 hover:text-brand-light transition-colors"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  Blog
                </Link>
                <Link
                  to="/crea-tu-web"
                  className="text-[#67c8f3] text-sm font-medium py-2 hover:text-white transition-colors"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  Crea tu web gratis
                </Link>
                <WhatsAppLink
                  placement="nav"
                  className="text-white text-sm font-medium py-2 hover:text-brand-light transition-colors"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  WhatsApp
                </WhatsAppLink>
              </div>
            </div>
          )}
        </>)}

        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/servicios" element={<ServicesIndex />} />
          <Route path="/servicios/:slug" element={<Services />} />
          <Route path="/blog" element={<BlogList />} />
          <Route path="/blog/:slug" element={<BlogPost />} />
          <Route path="/blog/admin" element={<Navigate to="/admin" replace />} />
          <Route
            path="/admin"
            element={
              <ProtectedRoute>
                <Suspense fallback={null}>
                  <Admin />
                </Suspense>
              </ProtectedRoute>
            }
          />
          <Route path="/login" element={<Login />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/lp/:slug" element={<AdLanding />} />
          <Route path="/crea-tu-web" element={<CreaTuWeb />} />
          <Route path="/precios" element={<Precios />} />
          <Route path="/crece_en_google" element={<CreceEnGoogle />} />
          <Route path="/mi-tienda" element={<Suspense fallback={null}><MiTienda /></Suspense>} />
          <Route path="/confirmar-datos" element={<Suspense fallback={null}><ConfirmarDatos /></Suspense>} />
          <Route path="/mi-espacio" element={<Suspense fallback={null}><MiEspacio /></Suspense>} />
          <Route path="/resena" element={<Suspense fallback={null}><Resena /></Suspense>} />
          <Route path="/guardar-clave" element={<Suspense fallback={null}><GuardarClave /></Suspense>} />
        </Routes>

        {!isAdmin && (<>
        <footer className="py-12 md:py-16 border-t border-white/5">
          <div className="container">
            <div className="flex flex-col md:flex-row justify-between items-center gap-8 mb-10 md:mb-12">
              <Link to="/" aria-label="Ir al inicio" className="shrink-0">
                <BrandLogo />
              </Link>
              <nav
                aria-label="Pie de página"
                className="flex flex-wrap items-center justify-center md:justify-end gap-x-6 gap-y-3 text-sm font-medium text-brand-muted max-w-full"
              >
                <Link to="/servicios" className="hover:text-white transition-colors">
                  Servicios
                </Link>
                <Link to="/precios" className="hover:text-white transition-colors">
                  Precios
                </Link>
                <Link to="/blog" className="hover:text-white transition-colors">
                  Blog
                </Link>
                <WhatsAppLink
                  placement="footer"
                  className="hover:text-white transition-colors"
                >
                  WhatsApp
                </WhatsAppLink>
                <Link to="/privacy" className="hover:text-white transition-colors">
                  Política de Privacidad
                </Link>
                <Link to="/terms" className="hover:text-white transition-colors">
                  Términos y Condiciones
                </Link>
                <Link to="/privacy#cookies" className="hover:text-white transition-colors">
                  Cookies
                </Link>
              </nav>
            </div>
            <div className="text-center text-sm border-t border-white/5 pt-8 text-brand-footer">
              {/* Identificación del proveedor (Ley 19.496 art. 12 A y D.S. 6/2021). */}
              <p className="text-xs mb-3 opacity-80">
                {RESPONSABLE.razonSocial} · RUT {RESPONSABLE.rut} · Las Condes, Santiago, Chile ·{' '}
                <a href={`mailto:${RESPONSABLE.correo}`} className="hover:text-white">{RESPONSABLE.correo}</a> · {PHONE_DISPLAY}
              </p>
              <p>&copy; {new Date().getFullYear()} NexCommit. Todos los derechos reservados.</p>
              <p className="mt-2 text-xs italic opacity-70">Mas que un proyecto, una alianza.</p>
            </div>
          </div>
        </footer>
        </>)}
        {!hideDock && <ContactDock topic={dockTopic} />}
      </div>
    </AuthProvider>
    </QueryClientProvider>
    </HelmetProvider>
  );
}

export default App;
