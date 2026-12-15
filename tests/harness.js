// SPDX-License-Identifier: GPL-2.0-or-later
// A tiny test harness for plain gjs: test(name, fn), and assertions.

const tests = [];

export function test(name, fn) {
    tests.push({name, fn});
}

export function eq(actual, expected, what = '') {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e)
        throw new Error(`${what ? `${what}: ` : ''}expected ${e}, got ${a}`);
}

export function ok(value, what = 'expected true') {
    if (!value)
        throw new Error(what);
}

export async function run() {
    let failed = 0;
    for (const {name, fn} of tests) {
        try {
            await fn();
            print(`ok   ${name}`);
        } catch (e) {
            failed++;
            print(`FAIL ${name}\n     ${e.message}`);
        }
    }
    print(`\n${tests.length - failed}/${tests.length} passed`);
    return failed;
}
