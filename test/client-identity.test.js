'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { version } = require('../package.json');

function nodeWithDependencies(ImapFlow, transferMailbox) {
  const module = { exports: {} };
  const dependencies = {
    imapflow: { ImapFlow },
    'n8n-workflow': { NodeOperationError: class extends Error {
      constructor(node, message) { super(message); }
    } },
    '../lib/transfer': { transferMailbox },
    '../lib/connection': require('../lib/connection'),
    '../package.json': require('../package.json'),
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../nodes/MailBridge.node.js'), 'utf8'), {
    module, require(name) {
      assert.ok(Object.hasOwn(dependencies, name), 'Unexpected dependency: ' + name);
      return dependencies[name];
    },
  });
  return new module.exports.MailBridge();
}

function context() {
  return {
    async getCredentials(type) {
      return type === 'imap'
        ? { host: 'imap.example.invalid', port: 993, secure: true, username: 'source', password: 'source-test-password' }
        : { mailAddress: 'target@example.invalid', password: 'target-test-password' };
    },
    getInputData: () => [{ json: {} }],
    getNodeParameter: (name, index, fallback) => fallback,
    getNode: () => ({ name: 'Mail Bridge' }),
    continueOnFail: () => false,
  };
}

test('source and destination identify the application and retain credentials and TLS', async () => {
  const clients = [];
  class Client {
    constructor(options) { this.options = options; clients.push(this); }
    async connect() {
      // Reproduce a provider rejecting the generic underlying library identity.
      assert.equal(this.options.clientInfo.name, 'n8n-mail-bridge');
      assert.equal(this.options.clientInfo.version, version);
      assert.equal(this.options.clientInfo.vendor, 'MephistoJB');
      assert.equal(this.options.clientInfo['support-url'], 'https://github.com/MephistoJB/n8n-nodes-mail-bridge/issues');
      this.authenticated = true;
    }
    async mailboxOpen(mailbox) { this.mailbox = mailbox; }
    async logout() { this.authenticated = false; this.closed = true; }
  }
  const node = nodeWithDependencies(Client, async ({ source, getTarget }) => {
    assert.equal(source, clients[0]);
    const target = await getTarget();
    assert.equal(target.mailbox, 'INBOX');
    return { success: true, transferred: 1 };
  });
  const output = await node.execute.call(context());
  assert.equal(output[0][0].json.transferred, 1);
  assert.equal(clients.length, 2);
  for (const client of clients) {
    assert.equal(client.options.secure, true);
    assert.equal(client.options.port, 993);
    assert.equal(client.closed, true);
  }
  assert.equal(clients[0].options.auth.user, 'source');
  assert.equal(clients[0].options.auth.pass, 'source-test-password');
  assert.equal(clients[1].options.auth.user, 'target@example.invalid');
  assert.equal(clients[1].options.auth.pass, 'target-test-password');
});

test('an authentication rejection retains the server explanation and performs no transfer', async () => {
  let attempts = 0;
  class Client {
    async connect() {
      attempts++;
      throw Object.assign(new Error('Command failed'), { responseText: 'authentication failed' });
    }
    close() {}
  }
  const node = nodeWithDependencies(Client, () => assert.fail('Transfer after rejected authentication'));
  await assert.rejects(node.execute.call(context()), /authentication failed/);
  assert.equal(attempts, 1);
});

test('continue-on-error returns the provider explanation for each input without transferring', async () => {
  class Client {
    async connect() { throw Object.assign(new Error('Command failed'), { responseText: 'authentication failed' }); }
    close() {}
  }
  const node = nodeWithDependencies(Client, () => assert.fail('Transfer after rejected authentication'));
  const ctx = { ...context(), continueOnFail: () => true,
    getInputData: () => [{ json: {} }, { json: {} }] };
  const [results] = await node.execute.call(ctx);
  assert.equal(results.length, 2);
  for (let i = 0; i < results.length; i++) {
    assert.equal(results[i].json.success, false);
    assert.equal(results[i].json.error, 'authentication failed');
    assert.equal(results[i].json.errors[0].message, 'authentication failed');
    assert.equal(results[i].json.transferred, 0);
    assert.equal(results[i].pairedItem.item, i);
  }
});

test('continue-on-error preserves earlier input results and closes authenticated clients', async () => {
  let closed = 0, transfers = 0;
  class Client {
    async connect() { this.authenticated = true; }
    async logout() { this.authenticated = false; closed++; }
  }
  const node = nodeWithDependencies(Client, async () => {
    if (++transfers === 2) throw new Error('Second input failed');
    return { success: true, transferred: 3 };
  });
  const ctx = { ...context(), continueOnFail: () => true,
    getInputData: () => [{ json: {} }, { json: {} }, { json: {} }] };
  const [results] = await node.execute.call(ctx);
  assert.equal(results.length, 3);
  assert.equal(results[0].json.success, true);
  assert.equal(results[0].json.transferred, 3);
  assert.equal(results[1].json.error, 'Second input failed');
  assert.equal(results[2].json.error, 'Second input failed');
  assert.equal(results[1].pairedItem.item, 1);
  assert.equal(results[2].pairedItem.item, 2);
  assert.equal(closed, 1);
});
