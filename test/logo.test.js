// The logo of a course in the source of its website. The pages are made up, in
// the forms that real websites of golf courses have.
// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { logosIn, mainColor, siteOf } from '../core/logo.js';

const links = (/** @type {string} */ html, name = 'Prairie Dunes Golf Club', address = 'https://www.prairiedunes.example/golf/') => logosIn(html, address, name).map(l => l.url.replace('https://www.prairiedunes.example', ''));

test('websites are read the way people and maps write them', () => {
  for (const [text, site] of [
    ['www.club.com', 'https://www.club.com/'], ['club.com/golf ', 'https://club.com/golf'], ['http://club.co.uk', 'http://club.co.uk/'], ['https://club.com/?utm=1#top', 'https://club.com/'], ['https://a.com; https://b.com', 'https://a.com/'],
  ]) assert.equal(siteOf(text), site, text);
  // Not the page of one course, or no page at all.
  for (const text of ['', 'golf club', 'https://www.facebook.com/club', 'https://www.golfnow.com/x', 'http://localhost/', 'http://192.168.0.1/', 'https://user:pw@club.com', 'javascript:alert(1)', 'http://[::1]/', 'club']) assert.equal(siteOf(text), null, text);
});

test('the icon for the home screen comes first, then the logo at the top, small icons last', () => {
  assert.deepEqual(links(`<head><link rel="shortcut icon" href="/favicon.ico"><link rel='apple-touch-icon' sizes='180x180' href='/touch.png'>
    <link rel="stylesheet" href="/icons.css"><meta property="og:image" content="/clubhouse.jpg"></head>
    <body><a class="navbar-brand" href="/"><img src="/header.png" alt=""></a><img src="/clubhouse.jpg" alt="Clubhouse"></body>`), ['/touch.png', '/header.png', '/favicon.ico']);
});

test('the largest version of a picture is taken, and each picture once', () => {
  assert.deepEqual(links('<img class="logo" src="data:image/gif;base64,x" data-src="/logo-300x100.png" srcset="/logo-300x100.png 300w, /logo-900x300.png 900w"><img class="logo sticky" src="/logo-150x50.png">'), ['/logo-900x300.png']);
  assert.deepEqual(links('<link rel="icon" sizes="32x32" href="/i-32x32.png"><link rel="icon" sizes="192x192" href="/i-192x192.png">'), ['/i-192x192.png']);
});

test('the marks of others are left out or put behind', () => {
  const html = '<img src="/img/logo-white.png" alt="Prairie Dunes Golf Club"><img src="/img/facebook-logo.png"><img src="/img/ghin_logo.png"><img src="/img/bank-logo.png" alt="First Bank">';
  assert.deepEqual(logosIn(html, 'https://www.prairiedunes.example/', 'Prairie Dunes Golf Club').map(l => [l.url.split('/').pop(), l.own]), [['logo-white.png', true], ['bank-logo.png', false]]);
});

test('a logo in the data for search engines counts, odd markup does no harm', () => {
  assert.deepEqual(links('<script type="application/ld+json">{"@type":"GolfCourse","logo":{"@type":"ImageObject","url":"https:\\/\\/cdn.example\\/crest.png"}}</script>'), ['https://cdn.example/crest.png']);
  for (const html of ['', '<img', '<img src=logo.png', '<link rel=icon>', '<img class="logo">', '<img class="logo" src="http://[bad">', '<'.repeat(5000), `<img alt="${'logo '.repeat(20000)}" src="/l.png">`]) assert.ok(Array.isArray(links(html)));
});

test('the main colour is the strongest one, not the most common', () => {
  const paint = (/** @type {[number[], number][]} */ ...parts) => Uint8ClampedArray.from(parts.flatMap(([rgb, times]) => Array.from({ length: times }, () => [...rgb, 255]).flat()));
  assert.equal(mainColor(paint([[255, 255, 255], 900], [[140, 21, 21], 80], [[20, 20, 20], 20])), '#8c1515');
  assert.equal(mainColor(paint([[255, 255, 255], 900], [[40, 40, 42], 100])), null, 'black on white has no colour');
  assert.equal(mainColor(new Uint8ClampedArray(400)), null, 'nothing but transparency');
  assert.equal(mainColor([]), null);
});
