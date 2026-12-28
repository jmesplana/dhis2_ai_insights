#!/usr/bin/env python3
"""Create or update the DHIS2 Routes that AI Insights needs for a hosted AI service.

Usage: python3 scripts/setup-ai-route.py openai|anthropic|azure|azure-claude [http://localhost:8085]

Prompts for the DHIS2 login and provider key, and for the resource and deployment names on Azure. Nothing is written to disk or printed.
Run it again to replace a key.
"""
import base64
import getpass
import json
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

AZURE = 'https://%s.services.ai.azure.com'
# Azure keys cannot list deployments, so those entries have no model list address.
PROVIDERS = {
    'openai': ('AI_OPENAI', 'https://api.openai.com/v1/chat/completions', 'https://api.openai.com/v1/models',
               lambda key: {'Authorization': 'Bearer ' + key}),
    'anthropic': ('AI_ANTHROPIC', 'https://api.anthropic.com/v1/messages', 'https://api.anthropic.com/v1/models',
                  lambda key: {'x-api-key': key, 'anthropic-version': '2023-06-01'}),
    'azure': ('AI_AZURE', AZURE + '/openai/v1/chat/completions', None, lambda key: {'api-key': key}),
    'azure-claude': ('AI_AZURE_CLAUDE', AZURE + '/anthropic/v1/messages', None,
                     lambda key: {'x-api-key': key, 'anthropic-version': '2023-06-01'}),
}


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in PROVIDERS:
        sys.exit(__doc__)
    code, chat, models, headers = PROVIDERS[sys.argv[1]]
    base = (sys.argv[2] if len(sys.argv) > 2 else 'http://localhost:8085').rstrip('/')
    url = urllib.parse.urlparse(base)
    if url.scheme != 'https' and url.hostname not in ('localhost', '127.0.0.1'):
        sys.exit('Use HTTPS for a remote server so the key is not sent in clear text.')
    deployment = ''
    if not models:
        # Accept either the resource name or the whole endpoint address.
        resource = re.sub(r'^https?://', '', input('Azure resource name or endpoint: ').strip()).split('/')[0].split('.')[0]
        if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9-]*', resource):
            sys.exit('Enter the resource name, for example my-resource.')
        chat = chat % resource
        deployment = input('Deployment name: ').strip()
        if not deployment:
            sys.exit('No deployment name entered.')
    user = input('DHIS2 username: ').strip()
    login = base64.b64encode((user + ':' + getpass.getpass('DHIS2 password: ')).encode()).decode()
    key = getpass.getpass(sys.argv[1] + ' API key (hidden): ').strip()
    if not key:
        sys.exit('No key entered.')

    def call(method, path, body=None):
        request = urllib.request.Request(base + '/api/' + path, method=method,
                                         data=json.dumps(body).encode() if body else None,
                                         headers={'Authorization': 'Basic ' + login,
                                                  'Content-Type': 'application/json'})
        try:
            with urllib.request.urlopen(request, timeout=70) as response:
                return response.status, json.loads(response.read() or b'{}')
        except urllib.error.HTTPError as error:
            return error.code, {}
        except urllib.error.URLError as error:
            sys.exit('Cannot reach ' + base + ': ' + str(error.reason))

    routes = [(code, chat, 'AI_CHAT_RUN')]
    if models:
        routes.append((code + '_MODELS', models, 'AI_INSIGHTS_CONFIGURE'))
    for route, target, authority in routes:
        status, found = call('GET', 'routes?fields=id&filter=code:eq:' + route)
        if status != 200:
            sys.exit('DHIS2 refused the login or Route access (HTTP %s).' % status)
        # DHIS2 erases the stored key on updates that omit it, so always send the complete Route.
        body = {'name': 'AI Insights ' + route, 'code': route, 'disabled': False, 'url': target,
                'responseTimeoutSeconds': 60, 'authorities': [authority],
                'auth': {'type': 'api-headers', 'headers': headers(key)}}
        existing = found.get('routes')
        status, _ = call('PUT', 'routes/' + existing[0]['id'], body) if existing else call('POST', 'routes', body)
        if status not in (200, 201):
            sys.exit('Could not save %s (HTTP %s). Creating Routes needs the ALL authority.' % (route, status))
        print(('Updated ' if existing else 'Created ') + route)

    if not models:
        limit = 'max_tokens' if sys.argv[1] == 'azure-claude' else 'max_completion_tokens'
        status, _ = call('POST', 'routes/' + code + '/run', {
            'model': deployment, limit: 100, 'messages': [{'role': 'user', 'content': 'Reply with OK.'}]})
        if status == 200:
            print('Key accepted. In AI Configuration choose "Enter name manually" and type: ' + deployment)
        else:
            print('Route saved, but the test failed (HTTP %s). Check the resource, deployment name and key.' % status)
        return

    status, result = call('GET', 'routes/' + code + '_MODELS/run')
    if status == 200:
        print('Key accepted. %d models listed. Now choose one in AI Configuration.' % len(result.get('data', [])))
    else:
        print('Routes saved, but listing models failed (HTTP %s). Check the key and network access.' % status)


main()
