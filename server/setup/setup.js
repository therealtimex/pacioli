/* Pacioli first run (server/routes/setup.ts): show the approver token once. */
/* eslint-disable */
(function () {
  'use strict';
  var $ = function (id) {
    return document.getElementById(id);
  };

  function only(id) {
    ['loading', 'pending', 'token', 'shown'].forEach(function (s) {
      $(s).hidden = s !== id;
    });
  }

  function error(message) {
    $('error').textContent = message;
    $('error').hidden = false;
  }

  function when(iso) {
    if (!iso) return 'earlier';
    var d = new Date(iso);
    return isNaN(d) ? 'at ' + iso : 'on ' + d.toLocaleString();
  }

  function showShown(state) {
    $('shownAt').textContent = when(state.shownAt);
    document.querySelectorAll('.dataDir').forEach(function (folder) {
      folder.textContent = state.dataDir || '(the Pacioli data folder)';
    });
    only('shown');
  }

  function load() {
    fetch('/api/setup', { cache: 'no-store' })
      .then(function (r) {
        return r.json();
      })
      .then(function (state) {
        if (state.firstRun === 'pending') only('pending');
        else showShown(state);
      })
      .catch(function () {
        error('Pacioli did not answer. Reload the page.');
      });
  }

  $('show').addEventListener('click', function () {
    $('show').disabled = true;
    // An earlier refusal goes: it mustn't stand beside the key.
    $('error').hidden = true;
    fetch('/api/setup/claim', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // Through a web server, the owner's one-time permission ('Show keys
      // once' in the README); asked only after the address refused.
      body: JSON.stringify(
        $('permission-ask').hidden
          ? { confirm: 'show-once' }
          : { confirm: 'show-once', release: $('permission').value }
      ),
      cache: 'no-store',
    })
      .then(function (r) {
        return r.json().then(function (body) {
          return { status: r.status, body: body };
        });
      })
      .then(function (res) {
        if (res.status === 200 && res.body.token) {
          $('value').value = res.body.token;
          only('token');
          $('value').focus();
          $('value').select();
        } else if (res.status === 410) {
          load();
        } else {
          error(
            (res.body.error && res.body.error.message) ||
              'Pacioli refused (' + res.status + ').'
          );
          if (
            res.body.error &&
            res.body.error.code === 'setup_through_web_server'
          )
            $('permission-ask').hidden = false;
          $('show').disabled = false;
        }
      })
      .catch(function () {
        error(
          'Pacioli did not answer. Reload the page; if it says the token was shown, follow the steps there.'
        );
      });
  });

  $('copy').addEventListener('click', function () {
    var value = $('value').value;
    var done = function () {
      $('copied').textContent = 'Copied.';
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(value).then(done, function () {
        $('value').select();
        $('copied').textContent = 'Select the token and copy it.';
      });
    } else {
      $('value').select();
      $('copied').textContent = 'Select the token and copy it.';
    }
  });

  $('saved').addEventListener('change', function () {
    $('continue').hidden = !$('saved').checked;
  });

  load();
})();
