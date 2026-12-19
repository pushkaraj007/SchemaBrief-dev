import { useEffect, useRef } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { isAnalyticsOptedOut } from './engine/analyticsPreference.ts';
import { SchemaBriefPage } from './pages/SchemaBriefPage.tsx';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

function RouteAnalyticsTracker() {
  const location = useLocation();
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    if (isAnalyticsOptedOut()) return;
    const pagePath = `${location.pathname}${location.search}`;
    if (typeof window.gtag === 'function') {
      window.gtag('event', 'page_view', {
        page_path: pagePath,
        page_title: document.title,
      });
    } else if (Array.isArray(window.dataLayer)) {
      window.dataLayer.push({
        event: 'page_view',
        page_path: pagePath,
        page_title: document.title,
      });
    }
  }, [location.pathname, location.search]);

  return null;
}

export default function App() {
  const routerBasename =
    import.meta.env.BASE_URL === '/'
      ? undefined
      : import.meta.env.BASE_URL.replace(/\/+$/, '');

  return (
    <BrowserRouter basename={routerBasename}>
      <RouteAnalyticsTracker />
      <Routes>
        {/* 100% Browser-Local SchemaBrief SEO Entry Routes */}
        <Route path="/" element={<SchemaBriefPage initialTab="welcome" />} />
        <Route path="/clean-csv" element={<SchemaBriefPage initialTab="explore" />} />
        <Route path="/csv-profiler" element={<SchemaBriefPage initialTab="explore" />} />
        <Route path="/csv-dashboard" element={<SchemaBriefPage initialTab="visuals" />} />
        <Route path="/data-diff" element={<SchemaBriefPage initialTab="diff" />} />
        <Route path="/vlookup-online" element={<SchemaBriefPage initialTab="mix" />} />
        <Route path="/ddl-visualizer" element={<SchemaBriefPage initialTab="mix" />} />
        <Route path="/excel-to-sql" element={<SchemaBriefPage initialTab="query" />} />
        <Route path="/text-to-sql" element={<SchemaBriefPage initialTab="query" />} />

        {/* Client-side fallback redirects (server.ts also handles real HTTP 301s) */}
        <Route path="/text-to-sql-prompt-builder" element={<Navigate to="/text-to-sql" replace />} />
        <Route path="/sql-validator" element={<Navigate to="/text-to-sql" replace />} />
        <Route path="/sql-playground" element={<Navigate to="/text-to-sql" replace />} />
        <Route path="/duckdb-online" element={<Navigate to="/text-to-sql" replace />} />
        <Route path="/csv-cleaner" element={<Navigate to="/clean-csv" replace />} />
        <Route path="/excel-cleaner" element={<Navigate to="/clean-csv" replace />} />
        <Route path="/csv-viewer" element={<Navigate to="/csv-profiler" replace />} />
        <Route path="/merge-csv" element={<Navigate to="/vlookup-online" replace />} />
        <Route path="/xlookup-online" element={<Navigate to="/vlookup-online" replace />} />
        <Route path="/compare-csv" element={<Navigate to="/data-diff" replace />} />
        <Route path="/xlsx-to-sql" element={<Navigate to="/excel-to-sql" replace />} />
        <Route path="/csv-to-sql" element={<Navigate to="/excel-to-sql" replace />} />
        <Route path="/schema-visualizer" element={<Navigate to="/ddl-visualizer" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
