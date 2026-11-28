"use client";

// The s.map studio home page, ported from studio-site/public/index.html. React renders the static shell once;
// initBispo (the original app.js) fills in the hero, grid and dropdowns and runs every interaction on top of it.
import { useEffect, useRef } from "react";
import "lenis/dist/lenis.css";
import "./bispo.css";
import { montreal, dmSans } from "./fonts";
import { initBispo } from "./initBispo";

const NAV = [
  ["/bispo", "Projects"],
  ["/bispo/about", "About us"],
  ["/bispo/digital-marketing", "Digital Marketing"],
  ["/bispo/contact", "Contact"],
];
const SearchIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></svg>
);
const Logo = () => <svg aria-hidden="true"><use href="#logo" /></svg>;

export default function BispoPage({ data, variant }) {
  const rootRef = useRef(null);
  useEffect(() => initBispo(rootRef.current, data), [data]);

  return (
    <div ref={rootRef} className={`bispo ${montreal.variable} ${dmSans.variable}${variant === "v2" ? " v2" : ""}`}>
      {/* Logo paths from LOGO2.svg, cropped to the wordmark; colored by CSS. */}
      <svg hidden>
        <symbol id="logo" viewBox="176 181 443 117">
          <path d="M417.12,265.27h-23.54v-2.98c0-13.98.02-27.96-.02-41.93,0-2.05-.08-4.16-.52-6.15-1.08-4.93-4.32-7.83-8.93-8.34-5.78-.64-10.47,1.41-12.36,6.15-1.16,2.91-1.74,6.23-1.78,9.38-.19,13.56-.08,27.13-.08,40.69v3.12h-23.7c-.04-.89-.12-1.84-.13-2.79,0-13.98,0-27.96-.01-41.93,0-1.4-.04-2.81-.17-4.21-.56-5.92-3.98-9.75-9.2-10.38-6.5-.79-11.44,1.98-13.21,7.84-.77,2.56-1.03,5.36-1.05,8.05-.1,13.48-.05,26.96-.05,40.45v3.03h-23.64v-79.05h23.58v6.47c14.56-12.49,29.07-11.97,42.14,1.35,4.23-5.65,10-8.58,16.88-9.75,19.19-3.26,35.16,9.04,35.83,28.54.59,17.18.17,34.4.19,51.61,0,.23-.12.46-.23.86"/>
          <path d="M532.59,186.1h23.53v6.73c.52-.16.79-.16.92-.29,9.59-10.36,28.89-11.5,41.32-3.39,14.3,9.33,20.12,23.05,19.2,39.67-.75,13.51-6.41,24.78-17.8,32.49-10.86,7.35-22.63,8.3-34.67,3.15-3.11-1.33-5.78-3.67-8.83-5.67v38.11h-23.66v-110.79ZM556.27,225.68c0,11.58,7.63,19.39,18.92,19.35,11.13-.04,18.76-7.89,18.77-19.31,0-11.42-7.61-19.29-18.73-19.35-11.3-.06-18.95,7.74-18.96,19.31"/>
          <path d="M514.84,265.3h-23.51v-6.58c-.43,0-.65-.06-.72,0-10.37,11.26-32.23,12.11-46.18.22-20.2-17.22-19.52-51.82,1.71-67.74,11.15-8.36,23.47-9.68,36.29-4.25,3.11,1.32,5.78,3.69,8.73,5.64v-6.42h23.68v79.12ZM491.24,225.78c.03-11.47-7.52-19.32-18.65-19.41-11.29-.09-19.02,7.73-19.05,19.25-.02,11.57,7.62,19.43,18.89,19.41,11.15-.02,18.78-7.82,18.8-19.25"/>
          <path d="M241.62,200.85c-6.74,3.64-13.34,7.2-20.11,10.86-.59-.82-1.13-1.6-1.7-2.37-2.96-3.91-7.96-5.68-12.32-3.97-1.31.52-2.63,1.97-3.15,3.3-.71,1.82.77,3.17,2.38,3.8,2.68,1.06,5.45,1.88,8.19,2.79,4.62,1.52,9.39,2.68,13.84,4.6,9.28,4.01,14.34,11.09,14.35,21.45.02,10.52-4.7,18.24-14.25,22.4-12.66,5.51-25.58,5.36-38.24-.25-6.65-2.95-11.32-8.1-14.54-14.79,6.85-3.9,13.58-7.74,20.45-11.65.26.47.48.79.63,1.14,3.61,8.63,12.37,8.98,18.13,7.39,1.89-.52,3.55-1.83,3.26-3.81-.2-1.35-1.49-3.1-2.73-3.62-3.79-1.59-7.81-2.6-11.7-3.97-4.04-1.43-8.16-2.72-12-4.58-17.39-8.43-14.57-30.17-3.7-38.78,12.81-10.15,41.13-10.91,53.23,10.06"/>
          <path d="M270.5,267.5c-8.24-.03-14.98-6.75-15.01-14.96-.02-8.31,6.81-15.11,15.15-15.07,8.24.04,14.99,6.76,15.02,14.96.04,8.28-6.82,15.09-15.16,15.06"/>
        </symbol>
        <symbol id="i-wa" viewBox="0 0 32 32"><path fill="currentColor" stroke="none" d="M26.576 5.363c-2.69-2.69-6.406-4.354-10.511-4.354-8.209 0-14.865 6.655-14.865 14.865 0 2.732 0.737 5.291 2.022 7.491l-0.038-0.070-2.109 7.702 7.879-2.067c2.051 1.139 4.498 1.809 7.102 1.809h0.006c8.209-0.003 14.862-6.659 14.862-14.868 0-4.103-1.662-7.817-4.349-10.507l0 0zM16.062 28.228h-0.005c-0 0-0.001 0-0.001 0-2.319 0-4.489-0.64-6.342-1.753l0.056 0.031-0.451-0.267-4.675 1.227 1.247-4.559-0.294-0.467c-1.185-1.862-1.889-4.131-1.889-6.565 0-6.822 5.531-12.353 12.353-12.353s12.353 5.531 12.353 12.353c0 6.822-5.53 12.353-12.353 12.353h-0zM22.838 18.977c-0.371-0.186-2.197-1.083-2.537-1.208-0.341-0.124-0.589-0.185-0.837 0.187-0.246 0.371-0.958 1.207-1.175 1.455-0.216 0.249-0.434 0.279-0.805 0.094-1.15-0.466-2.138-1.087-2.997-1.852l0.010 0.009c-0.799-0.74-1.484-1.587-2.037-2.521l-0.028-0.052c-0.216-0.371-0.023-0.572 0.162-0.757 0.167-0.166 0.372-0.434 0.557-0.65 0.146-0.179 0.271-0.384 0.366-0.604l0.006-0.017c0.043-0.087 0.068-0.188 0.068-0.296 0-0.131-0.037-0.253-0.101-0.357l0.002 0.003c-0.094-0.186-0.836-2.014-1.145-2.758-0.302-0.724-0.609-0.625-0.836-0.637-0.216-0.010-0.464-0.012-0.712-0.012-0.395 0.010-0.746 0.188-0.988 0.463l-0.001 0.002c-0.802 0.761-1.3 1.834-1.3 3.023 0 0.026 0 0.053 0.001 0.079l-0-0.004c0.131 1.467 0.681 2.784 1.527 3.857l-0.012-0.015c1.604 2.379 3.742 4.282 6.251 5.564l0.094 0.043c0.548 0.248 1.25 0.513 1.968 0.74l0.149 0.041c0.442 0.14 0.951 0.221 1.479 0.221 0.303 0 0.601-0.027 0.889-0.078l-0.031 0.004c1.069-0.223 1.956-0.868 2.497-1.749l0.009-0.017c0.165-0.366 0.261-0.793 0.261-1.242 0-0.185-0.016-0.366-0.047-0.542l0.003 0.019c-0.092-0.155-0.34-0.247-0.712-0.434z"/></symbol>
        <symbol id="i-ig" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".6"/></symbol>
      </svg>

      <nav className="glass bar" aria-label="Main">
        <a href="/bispo" className="logo" aria-label="s.map, home"><Logo /></a>
        <div className="links" id="links">
          {NAV.map(([href, label], i) => <a key={href} href={href} aria-current={i === 0 ? "page" : undefined}>{label}</a>)}
        </div>
        <button className="search-btn" id="search-btn" aria-label="Search" aria-expanded="false" aria-controls="search-drop"><SearchIcon /></button>
        <button className="filter-btn" id="filter-btn" aria-expanded="false" aria-controls="filter">Filter</button>
        <button className="menu-btn" id="menu-btn" aria-expanded="false" aria-controls="menu">Menu</button>
        {/* Search mode: the bar's contents fade out and this fades in across the same bar */}
        <div className="bar-search" role="search">
          <SearchIcon />
          <input id="q" type="search" placeholder="Search projects, clients, categories…" autoComplete="off" aria-label="Search projects" aria-controls="search-results" />
          <button className="search-close" id="search-close" aria-label="Close search"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
        </div>
      </nav>

      {/* Dropdowns grow out of the nav bar: a frosted panel slides down behind it, then the contents drop in */}
      <div className="drop filter" id="filter" inert>
        <div className="drop-clip" aria-hidden="true"><div className="drop-bg" /></div>
        <div className="drop-body">
          <div className="chips drop-item" style={{ "--i": 0 }} id="tags" aria-label="Categories" />
          <div className="filter-foot drop-item" style={{ "--i": 1 }}>
            <div className="dd">
              <button className="dd-btn" id="client-btn" aria-haspopup="listbox" aria-expanded="false" aria-controls="client-list">All clients</button>
              <ul className="dd-list" id="client-list" role="listbox" tabIndex={-1} aria-label="Filter by client" hidden data-lenis-prevent="" />
            </div>
            <button className="clear" id="clear">Clear</button>
          </div>
        </div>
      </div>

      <div className="drop" id="search-drop" inert>
        <div className="drop-clip" aria-hidden="true"><div className="drop-bg" /></div>
        <div className="drop-body">
          <p className="drop-label drop-item" style={{ "--i": 0 }} id="search-label" aria-live="polite">Browse by category</p>
          <ul className="results drop-item" style={{ "--i": 1 }} id="search-results" />
        </div>
      </div>

      <div className="drop" id="menu" inert>
        <div className="drop-clip" aria-hidden="true"><div className="drop-bg" /></div>
        <nav className="drop-body menu-links" aria-label="Main">
          {NAV.map(([href, label], i) => (
            <a key={href} className="drop-item" style={{ "--i": i }} href={href} aria-current={i === 0 ? "page" : undefined}>{label}</a>
          ))}
        </nav>
      </div>

      <header className="hero" id="hero" aria-roledescription="carousel" aria-label="Featured projects">
        <div className="slides" id="slides" />
        <button className="glass arrow prev" id="prev" aria-label="Previous project"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>
        <button className="glass arrow next" id="next" aria-label="Next project"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg></button>
        <div className="hero-info">
          <a className="now" id="now" data-project="" href="#"><span className="now-client" id="now-client" /><span className="now-title" id="now-title" /></a>
          <span className="now-no" aria-live="polite"><span className="now-cur" id="now-cur" /> / <span id="now-total" /></span>
        </div>
        <div className="timebar">
          <div className="segs" id="segs" />
        </div>
      </header>

      <main id="work">
        <section className="statement">
          <h1>We build brands with <em>purpose</em>,<br /> design, and identity.</h1>
        </section>

        <div className="work-head">
          <h2>Selected work <span id="count" /></h2>
          <div className="active" id="active" />
        </div>
        <section className="grid" id="grid" aria-label="Projects" />
        <section className="index" id="clients" aria-label="Clients" hidden>
          <div className="index-stage"><ol className="index-drum" id="drum" /></div>
        </section>
      </main>

      <footer>
        <a href="/bispo" className="logo" aria-label="s.map, home"><Logo /></a>
        <nav className="foot-links" aria-label="Footer">
          {NAV.map(([href, label]) => <a key={href} href={href}>{label}</a>)}
        </nav>
        <div className="social">
          <a href="https://instagram.com/" aria-label="Instagram" target="_blank" rel="noopener"><svg aria-hidden="true"><use href="#i-ig" /></svg></a>
          <a href="https://wa.me/" aria-label="WhatsApp" target="_blank" rel="noopener"><svg aria-hidden="true"><use href="#i-wa" /></svg></a>
        </div>
      </footer>

      <div className="view-toggle glass" role="group" aria-label="View work by" inert>
        <button type="button" data-view="" aria-pressed="true">Projects</button>
        <button type="button" data-view="clients" aria-pressed="false">Clients</button>
        <button type="button" className="pill-search" data-pill-search="" aria-label="Search projects"><SearchIcon /></button>
      </div>

      <a className="wa" href="https://wa.me/" aria-label="Chat on WhatsApp" target="_blank" rel="noopener"><svg aria-hidden="true"><use href="#i-wa" /></svg></a>

      <div className="wipe" aria-hidden="true" />
    </div>
  );
}
