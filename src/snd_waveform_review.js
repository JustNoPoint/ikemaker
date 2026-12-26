'use strict';

const { pathKey } = require('./snd_voice_destination');
const sessions = new Map(), observers = new Map();

function publish(filename) {
    for (const callback of observers.get(pathKey(filename)) || []) callback();
}

function watch(filename, callback) {
    const key=pathKey(filename);
    const listeners=observers.get(key) || new Set();
    listeners.add(callback);
    observers.set(key,listeners);
    return ()=>{
        listeners.delete(callback);
        if (!listeners.size && observers.get(key)===listeners) observers.delete(key);
    };
}

function register(filename, review) {
    const key=pathKey(filename), records=sessions.get(key) || new Set();
    records.add(review);
    sessions.set(key,records);
    publish(filename);
    return ()=>{
        records.delete(review);
        if (!records.size && sessions.get(key)===records) sessions.delete(key);
        publish(filename);
    };
}

function hasOpen(filename) {
    return Boolean(sessions.get(pathKey(filename))?.size);
}

function resolve(filename, origin) {
    const records=sessions.get(pathKey(filename));
    if (!records?.size) return {reason:'Open and preview a Process Audio draft for this SND first.'};
    if (records.size!==1) return {reason:'Several Process Audio reviews are open for this SND. Finish or close the other reviews first.'};
    const [review]=records;
    if (!origin?.current() || review.origin?.panel!==origin.panel || review.origin?.binding!==origin.binding || !review.origin.current()) {
        return {reason:'This Process Audio review belongs to a different or stale SND Viewer.'};
    }
    return {review};
}

function state(filename, origin) {
    const {review,reason}=resolve(filename,origin);
    return { save:reason || review.reason('save'), discard:reason || review.reason('discard') };
}

async function act(api, filename, origin, action) {
    const {review,reason}=resolve(filename,origin);
    const unavailable=reason || review.reason(action);
    if (unavailable) throw Error(unavailable);
    const plan=review.plan(action);
    const save=action==='save', label=save ? (plan.kept ? 'Save kept edits' : 'Save reviewed preview') : 'Discard draft';
    const title=save ? 'Save waveform changes to this SND?' : 'Discard this waveform draft?';
    const answer=await api.window.showWarningMessage(title,{modal:true,detail:[filename,...plan.details].join('\n')},label);
    if (answer!==label) return false;
    if (resolve(filename,origin).review!==review || !review.current(plan)) {
        throw Error('The owning SND Viewer or Process Audio draft changed while confirmation was open. Review it again.');
    }
    await review.apply(plan);
    return true;
}

module.exports = { act, state, watch, register, publish, hasOpen };
