import React from 'react';

const Leg = ({ className, color, shoe }) => (
  <g className={className}>
    <path d="M37 60 L37 73 L36 85" fill="none" stroke={color} strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M32 84.5 h7.5 q6.5 1 6.5 5.5 v1 h-14 z" fill={shoe} />
  </g>
);

const PutraHead = () => (
  <>
    <path d="M28.5 13 q-3 9 1.5 15 l6 1 l1 -14 z" fill="var(--hj-hair)" />
    <circle cx="39" cy="20" r="10.5" fill="var(--hj-skin)" />
    <path d="M28.6 20 q-1 -8 5 -9 l2.5 5 l-1.5 5 z" fill="var(--hj-hair)" />
    <circle cx="34.5" cy="21.5" r="2.4" fill="var(--hj-skin)" />
    <path d="M28 14.5 L29.6 6 Q39 1.8 48 6.4 L49.8 14.6 Q39 10.8 28 14.5 Z" fill="var(--hj-ink)" />
    <path d="M28 14.5 Q39 10.8 49.8 14.6 L49.4 12.4 Q39 8.6 28.4 12.2 Z" fill="var(--hj-trim)" />
  </>
);

const PutriHead = () => (
  <>
    <path d="M39 6.5 Q24.5 6 25 23 Q25 35 21.5 41 Q32 47 47 42.5 Q50.5 37 48.5 31 Z" fill="var(--hj-veil)" />
    <ellipse cx="41.5" cy="20.5" rx="8.4" ry="9.4" fill="var(--hj-skin)" />
    <path d="M39 6.5 Q49.5 6.8 50.6 17 Q44 10.6 33.5 15.5 Q33 9 39 6.5 Z" fill="var(--hj-veil)" />
    <path d="M33.5 15.5 Q44 10.6 50.6 17" fill="none" stroke="var(--hj-trim)" strokeWidth="1.5" strokeLinecap="round" />
  </>
);

// Santri berjalan ke kanan sambil membawa mushaf. Warna diatur lewat variabel --hj-* pada induknya.
const WalkingSantri = ({ putri = false, className }) => (
  <svg viewBox="0 0 72 94" className={className} aria-hidden="true" focusable="false">
    <g className="hj-body">
      <Leg className="hj-leg hj-leg-back" color="var(--hj-cloth-deep)" shoe="var(--hj-shoe)" />
      <Leg className="hj-leg hj-leg-front" color="var(--hj-pants)" shoe="var(--hj-shoe)" />

      <rect x="16.5" y="33" width="15" height="22" rx="6" fill="var(--hj-bag)" />
      <path d="M17.5 45 h12 v5 a4 4 0 0 1 -4 4 h-4 a4 4 0 0 1 -4 -4 z" fill="var(--hj-bag-deep)" />

      {putri ? (
        <path d="M30.5 33 Q38 29.5 45 33 Q48.5 50 51.5 70.5 Q38 76 23.5 70.5 Q28 50 30.5 33 Z" fill="var(--hj-cloth)" />
      ) : (
        <path d="M30.5 33.5 Q38 29.5 45 33.5 Q48 47 48.5 63 Q38 66.5 27 63 Q28.5 47 30.5 33.5 Z" fill="var(--hj-cloth)" />
      )}
      <path d="M33.5 33 Q29.5 43 32.5 54" fill="none" stroke="var(--hj-bag-deep)" strokeWidth="2.6" strokeLinecap="round" />

      {putri ? <PutriHead /> : <PutraHead />}
      <ellipse cx="45.2" cy="19.6" rx="1.15" ry="1.6" fill="var(--hj-ink)" />
      <path d="M43.6 25 q2 1.5 3.8 -0.3" fill="none" stroke="var(--hj-ink)" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="42" cy="23.6" r="1.7" fill="var(--hj-blush)" />

      <g className="hj-arm">
        <g transform="rotate(14 54 44)">
          <rect x="49" y="36.5" width="11" height="14.5" rx="1.8" fill="var(--hj-book)" />
          <path d="M58.6 37.6 v12.3" stroke="var(--hj-paper)" strokeWidth="1.4" />
          <path d="M53.6 41 l2.1 2.6 l-2.1 2.6 l-2.1 -2.6 z" fill="var(--hj-paper)" />
        </g>
        <path d="M37.5 37.5 L38.5 49 L49.5 47.5" fill="none" stroke="var(--hj-cloth-deep)" strokeWidth="6.4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="51" cy="47.2" r="3" fill="var(--hj-skin)" />
      </g>
    </g>
  </svg>
);

export default WalkingSantri;
