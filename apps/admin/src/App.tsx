import React from 'react';

export function App(): React.JSX.Element {
  return (
    <main
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100vh',
        margin: 0,
        fontFamily: 'system-ui, -apple-system, sans-serif',
        backgroundColor: '#f6f7f9',
        color: '#1f2937',
      }}
    >
      <div
        style={{
          padding: '2.5rem',
          borderRadius: '12px',
          backgroundColor: '#ffffff',
          boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)',
          textAlign: 'center',
          maxWidth: '480px',
        }}
      >
        <h1 style={{ margin: '0 0 1rem 0', fontSize: '1.75rem', fontWeight: 600 }}>
          Krona — заглушка
        </h1>
        <p style={{ margin: '0 0 1.5rem 0', color: '#4b5563', lineHeight: 1.5 }}>
          Business Platform Admin (Pilot 1 Monorepo Foundation)
        </p>
        <div
          style={{
            fontSize: '0.875rem',
            color: '#6b7280',
            borderTop: '1px solid #e5e7eb',
            paddingTop: '1rem',
          }}
        >
          React 19 + TypeScript + Vite SPA
        </div>
      </div>
    </main>
  );
}
