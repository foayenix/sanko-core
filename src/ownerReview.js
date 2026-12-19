'use strict';

const { citation, context } = require('./atlasReview');
const db = require('./services/supabase');
const { isOwner } = require('./utils/isOwner');
const { isDeepStrictEqual } = require('node:util');

const fields = ['condition_local', 'condition_std', 'plants', 'preparation', 'dosage', 'notes'];
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function cleanPlant(input) {
  const plant = {};
  for (const [key, limit] of Object.entries({ local_name: 100, botanical: 160, language: 70, region: 100, source: 900 })) {
    const value = input?.[key] ?? '';
    if (typeof value !== 'string' || value.includes('\0')) return null;
    plant[key] = value.trim().normalize('NFC');
    if (plant[key].length > limit) return null;
  }
  if (input.atlas != null) {
    const original = citation(input.atlas);
    if (!original) return null;
    plant.atlas = original.atlas;
  }
  return plant.local_name && plant.source ? plant : null;
}

function checked({ data, error }) {
  if (error) throw error;
  return data;
}

// Keep record contents, citations and decision notes out of the initial page.
const store = {
  async snapshot() {
    const index = () => db.getClient().from('owner_review_index');
    const [pending, recent] = await Promise.all([
      index().select('*', { count: 'exact' }).is('decision', null).order('submitted_at').order('id').limit(50),
      index().select('*').not('decision', 'is', null).order('decided_at', { ascending: false }).limit(50),
    ]);
    return { pending: checked(pending), recent: checked(recent), total: pending.count };
  },
  async submit(plant, submitted_by) {
    return checked(await db.getClient().from('owner_reviews').insert({ plant, submitted_by }).select('id').single());
  },
  async record(code, reviewer_ref) {
    const row = checked(await db.getClient().from('formulations')
      .select('id,practitioner_id,' + fields.join(',')).eq('short_code', code).eq('status', 'active').maybeSingle());
    if (!row) return null;
    await db.writeAuditEvent({ subject_id: row.practitioner_id, action: 'read', resource_type: 'formulation',
      resource_id: row.id, metadata: { reviewer_ref, purpose: 'owner_review' } });
    return Object.fromEntries(fields.map(key => [key, row[key]]));
  },
  async detail(id, reviewer_ref) {
    const row = checked(await db.getClient().from('owner_reviews')
      .select('plant,decision,reason,decided_by,decided_at,submitted_by,submitted_at,corrections(id,practitioner_id,formulation_id,field,before_value,after_value,note,formulations(short_code))')
      .eq('id', id).maybeSingle());
    if (!row) return null;
    const { corrections: correction, ...summary } = row;
    if (row.plant) {
      const lessons = checked(await db.getClient().from('owner_reviews')
        .select('plant,decision,reason,decided_at').contains('plant',context(row.plant))
        .not('decision','is',null).neq('id',id).order('decided_at',{ascending:false}).limit(5));
      return { ...summary, lessons, original: citation(row.plant.atlas)?.source };
    }
    if (!correction || !fields.includes(correction.field)) return null;
    const code = correction.formulations?.short_code;
    const values = code ? await store.record(code, reviewer_ref) : null;
    if (!values) {
      await db.writeAuditEvent({ subject_id: correction.practitioner_id, action: 'read', resource_type: 'correction',
        resource_id: correction.id, metadata: { reviewer_ref, purpose: 'owner_review' } });
    }
    const lessons = values ? checked(await db.getClient().from('owner_reviews')
      .select('decision,reason,decided_at,corrections!inner(formulation_id,field)')
      .eq('corrections.formulation_id',correction.formulation_id).eq('corrections.field',correction.field)
      .not('decision','is',null).neq('id',id).order('decided_at',{ascending:false}).limit(3)) : [];
    return { ...summary, lessons, code, field: correction.field, before: correction.before_value, after: correction.after_value,
      note: correction.note, stale: !values || !isDeepStrictEqual(values[correction.field], correction.before_value) };
  },
  async decide(id, decision, reason, ref) {
    if (decision === 'approved') {
      const row = checked(await db.getClient().from('owner_reviews').select('plant').eq('id',id).maybeSingle());
      if (row?.plant?.atlas && !citation(row.plant.atlas)) return 'citation';
    }
    return checked(await db.getClient().rpc('decide_owner_review', {
      p_id: id, p_decision: decision, p_reason: reason, p_owner: ref,
    }));
  },
};

async function snapshot(operator) {
  if (!isOwner(operator)) return { state: 'restricted' };
  try { return { state: 'ready', ...await store.snapshot() }; }
  catch { return { state: 'unavailable' }; }
}

function install(router, auth, json, guard) {
  const route = (path, handler) => router.post('/api/owner/' + path, auth, json, guard, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!isOwner(req.operator)) return res.status(403).json({ error: 'Requires the named Sanko owner account.' });
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return res.status(400).json({ error: 'Invalid request.' });
    try {
      await handler(req.body, req.operator.ref, res);
    } catch (err) {
      if (err.code === '23505') return res.status(409).json({ error: 'That mapping is already awaiting review.' });
      res.status(503).json({ error: 'Review unavailable. Refresh the inbox to check the latest state.' });
    }
  });
  route('atlas', async ({ atlas }, ref, res) => {
    const plant = citation(atlas);
    if (!plant) return res.status(400).json({error:'This citation does not match the current Atlas. Copy the entry again.'});
    res.json(plant);
  });
  route('plant', async (body, ref, res) => {
    const plant = cleanPlant(body);
    if (!plant) return res.status(400).json({ error: 'Check the local name, source and field lengths.' });
    res.status(201).json(await store.submit(plant, ref));
  });
  route('record', async ({ code }, ref, res) => {
    if (typeof code !== 'string' || !/^FM-[0-9]{5,12}$/.test(code)) return res.sendStatus(400);
    const values = await store.record(code, ref);
    if (!values) return res.status(404).json({ error: 'No active record found.' });
    res.json(values);
  });
  route('detail', async ({ id }, ref, res) => {
    if (typeof id !== 'string' || !uuid.test(id)) return res.sendStatus(400);
    const row = await store.detail(id, ref);
    if (!row) return res.status(404).json({ error: 'Proposal no longer available.' });
    res.json(row);
  });
  route('decision', async ({ id, decision, reason }, ref, res) => {
    if (typeof id !== 'string' || !uuid.test(id) || !['approved', 'returned'].includes(decision) ||
        typeof reason !== 'string' || !reason.trim() || reason.length > 600 || reason.includes('\0')) {
      return res.status(400).json({ error: 'Choose a decision and give a reason of up to 600 characters.' });
    }
    const result = await store.decide(id, decision, reason.trim(), ref);
    if (result !== decision) {
      const message = result === 'citation' ? 'Return this proposal and check the latest Atlas source.' :
        result === 'stale' ? 'The original field changed. Return this proposal and check the latest record.' :
        result === 'incomplete' ? 'A botanical name is required for approval.' : 'This item is no longer pending. Refresh to see the decision.';
      return res.status(409).json({ error: message });
    }
    res.json({ ok: true, decision, decided_by: ref });
  });
}

module.exports = { fields, store, isOwner, snapshot, install, cleanPlant };
