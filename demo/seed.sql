-- Synthetic data, loaded only by the disposable demo runtime. A fictional bike
-- shop with two locations; every person, review and reply is made up.
INSERT INTO settings (org_id, voice, signature, regulated, auto_reply, auto_since, auto_min_stars, auto_daily_cap, updated_at, updated_by) VALUES
 ('demo', 'Ruota is a family bike shop with two workshops in Bologna: repairs while you wait, e-bike servicing and secondhand bikes we have checked ourselves. We talk like neighbours, short and warm. Unhappy customers can call the workshop on 051 000 0000.', 'Giulia, Ruota', 0, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now','-14 days'), 5, 10, strftime('%Y-%m-%dT%H:%M:%fZ','now','-14 days'), 'giulia@example.com');

INSERT INTO locations (id, org_id, account, title, address, category, maps_uri, new_review_uri, selected, average_rating, total_reviews, last_synced_at, created_at) VALUES
 ('locations/1001', 'demo', 'accounts/demo', 'Ruota Bike Workshop · Centro', 'Via dell''Esempio 12, 40100 Bologna', 'Bicycle repair shop', NULL, NULL, 1, 4.7, 212, strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 hours'), strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days')),
 ('locations/1002', 'demo', 'accounts/demo', 'Ruota Bike Workshop · Navile', 'Via Demo 48, 40100 Bologna', 'Bicycle shop', NULL, NULL, 1, 4.5, 96, strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 hours'), strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days'));

INSERT INTO reviews (id, review_key, org_id, location_id, reviewer, rating, comment, created_time, updated_time, status, draft, draft_at, needs_person, reply, reply_state, reply_violation, reply_time, replied_by, decided_by, decided_at, first_seen_at) VALUES
 ('accounts/demo/locations/1001/reviews/demo-r01', 'demo-r01', 'demo', 'locations/1001', 'Chiara B.', 5,
  'Snapped a chain on the way to work and they had me back on the road in twenty minutes. Fair price, no upselling.',
  strftime('%Y-%m-%dT%H:%M:%fZ','now','-3 hours'), strftime('%Y-%m-%dT%H:%M:%fZ','now','-3 hours'), 'new',
  'Twenty minutes is about what a chain should take, so we are glad it worked out before your morning got away from you. Ride safe, and come by if anything else starts to creak.
Giulia, Ruota', strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 hours'), NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 hours')),
 ('accounts/demo/locations/1001/reviews/demo-r02', 'demo-r02', 'demo', 'locations/1001', 'Tom Hughes', 2,
  'Booked an e-bike service for Saturday, waited 40 minutes past my slot and nobody told me why. The work itself was fine.',
  strftime('%Y-%m-%dT%H:%M:%fZ','now','-26 hours'), strftime('%Y-%m-%dT%H:%M:%fZ','now','-26 hours'), 'flagged',
  'You are right that a 40 minute wait with no word from us is not good enough, and we are sorry. Saturdays got away from us that day. If you call the workshop on 051 000 0000, we would like to make the next service up to you.
Giulia, Ruota', strftime('%Y-%m-%dT%H:%M:%fZ','now','-25 hours'), '2-star review', NULL, NULL, NULL, NULL, NULL, NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now','-25 hours')),
 ('accounts/demo/locations/1002/reviews/demo-r03', 'demo-r03', 'demo', 'locations/1002', 'Luca Ferri', 4,
  'Bought a secondhand city bike, they adjusted the saddle and brakes before I left. Would have liked a lock deal.',
  strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 days'), strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 days'), 'new',
  'Glad the saddle and brakes were set before you rode off: that is the part of a secondhand bike we never skip. Fair point on locks, we will look at pairing one with the city bikes.
Giulia, Ruota', strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 days'), NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 days')),
 ('accounts/demo/locations/1002/reviews/demo-r04', 'demo-r04', 'demo', 'locations/1002', 'Anonymous', 1,
  'Fell off after the repair, the front brake was loose. Thinking about what to do next.',
  strftime('%Y-%m-%dT%H:%M:%fZ','now','-4 days'), strftime('%Y-%m-%dT%H:%M:%fZ','now','-4 days'), 'flagged', '', NULL, '1-star review; mentions an injury and possible legal action', NULL, NULL, NULL, NULL, NULL, NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now','-4 days')),
 ('accounts/demo/locations/1001/reviews/demo-r05', 'demo-r05', 'demo', 'locations/1001', 'Sara Conti', 5,
  '',
  strftime('%Y-%m-%dT%H:%M:%fZ','now','-5 days'), strftime('%Y-%m-%dT%H:%M:%fZ','now','-5 days'), 'new', '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now','-5 days')),
 ('accounts/demo/locations/1001/reviews/demo-r06', 'demo-r06', 'demo', 'locations/1001', 'Marco Rinaldi', 5,
  'Best workshop in the centre. They explained what was worn and what could wait.',
  strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 days'), strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 days'), 'replied', '', NULL, NULL,
  'Telling people what can wait is half the job, so it is good to hear it landed. See you at the next check-up.
Giulia, Ruota', 'APPROVED', NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now','-20 hours'), 'auto', 'auto', strftime('%Y-%m-%dT%H:%M:%fZ','now','-20 hours'), strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 days')),
 ('accounts/demo/locations/1002/reviews/demo-r07', 'demo-r07', 'demo', 'locations/1002', 'Elena V.', 5,
  'Quick puncture fix on my kid''s bike, they even let her pump the tyre herself.',
  strftime('%Y-%m-%dT%H:%M:%fZ','now','-3 days'), strftime('%Y-%m-%dT%H:%M:%fZ','now','-3 days'), 'replied', '', NULL, NULL,
  'She did a proper job on that tyre. Bring her back whenever she wants to learn the next fix.
Giulia, Ruota', 'APPROVED', NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now','-3 days'), 'giulia@example.com', 'giulia@example.com', strftime('%Y-%m-%dT%H:%M:%fZ','now','-3 days'), strftime('%Y-%m-%dT%H:%M:%fZ','now','-3 days')),
 ('accounts/demo/locations/1001/reviews/demo-r08', 'demo-r08', 'demo', 'locations/1001', 'Paolo G.', 4,
  'Good service, a bit pricey for a basic tune-up.',
  strftime('%Y-%m-%dT%H:%M:%fZ','now','-9 days'), strftime('%Y-%m-%dT%H:%M:%fZ','now','-9 days'), 'replied', '', NULL, NULL,
  'Thanks for saying so. Our basic tune-up includes a full brake and gear adjustment, which is where most of the time goes, but we hear you on the price.',
  'APPROVED', NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now','-8 days'), 'google', NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now','-9 days'));

INSERT INTO sync_schedule (id, org_id, job_id, run_at, last_run_at, last_result) VALUES
 (1, 'demo', 'demo-job', strftime('%Y-%m-%dT%H:%M:%fZ','now','+4 hours'), strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 hours'), '{"locations":2,"changed":1,"autoPosted":1,"autoHeld":0,"errors":[]}');
