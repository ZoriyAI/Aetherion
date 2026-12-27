#!/usr/bin/env python3
"""Optional operator acceptance with the official Python MCP SDK. Uses synthetic queries only."""
import argparse
import asyncio
import hashlib
import json
import os
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from mcp.shared.exceptions import McpError


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


async def check(home):
    catalog = home / 'data/catalog-v2.sqlite'
    before = digest(catalog)
    env = {k: os.environ[k] for k in ('PATH', 'JAVA_HOME') if k in os.environ}
    env['LC_ALL'] = 'C.UTF-8'
    env['AETHERION_KNOWLEDGE_CONFIG'] = str(home / 'examples/knowledge-mcp.json')
    args = StdioServerParameters(command='bash', cwd=str(home), env=env,
                                 args=['bin/server-app', '--mcp-server', 'data/catalog-v2.sqlite'])
    async with stdio_client(args) as (reader, writer), ClientSession(reader, writer) as session:
        hello = await session.initialize()
        assert hello.serverInfo.name == 'aetherion-catalog'
        await session.send_ping()
        tools = (await session.list_tools()).tools
        assert {t.name for t in tools} == {'catalog_search', 'catalog_dictionary', 'rules_lookup'}
        assert all(t.annotations.readOnlyHint and not t.annotations.openWorldHint for t in tools)

        async def call(name, fields):
            result = await session.call_tool(name, fields)
            assert not result.isError and len(result.content) == 1
            return json.loads(result.content[0].text)

        tool = next(t for t in tools if t.name == 'rules_lookup')
        ids = tool.inputSchema['properties']['topics']['items']['enum']
        assert len(set(ids)) == len(ids) >= 69
        for i in range(0, len(ids), 5):
            rules = await call('rules_lookup', {'topics': ids[i:i + 5]})
            assert rules['edition'] == 'SRD-5.2.1' and rules['usage'] == 'ADVISORY'
            assert [c['id'] for c in rules['cards']] == ids[i:i + 5]
            assert all(c['section'] and c['rule'] for c in rules['cards'])
        dictionary = (await call('catalog_dictionary', {}))['dictionary']
        assert 'env:forest' in dictionary['environment']
        armor = {'all': [{'field': 'category', 'code': 'armor:medium'},
                         {'field': 'base_ac', 'min': 14},
                         {'field': 'stealth_disadvantage', 'code': 'false'},
                         {'field': 'base_cost_cp', 'max': 40000}]}
        for locale, name in [('RU', 'Кираса'), ('EN', 'Breastplate')]:
            row = await call('catalog_search', {'filter': armor, 'locale': locale, 'limit': 2})
            assert row['total'] == 1 and row['matches'][0]['id'] == 'armor:breastplate', row
            assert row['matches'][0]['name'] == name and row['matches'][0]['admission'] == 'ACCEPTED'
        forest = await call('catalog_search', {'filter': {'field': 'environment', 'code': 'env:forest'}})
        assert forest['total'] > 8 and len(forest['matches']) == 8
        assert all(m['admission'] == 'ACCEPTED' for m in forest['matches'])
        for bad in ({'sql': 'SELECT 1'}, {'filter': armor, 'includeReferences': True},
                    {'filter': armor, 'limit': 9}, {'filter': armor, 'seat': 'p1'}):
            try:
                await session.call_tool('catalog_search', bad)
            except McpError as failure:
                assert failure.error.code == -32602
            else:
                raise AssertionError('Accepted invalid input')
    assert digest(catalog) == before
    print(json.dumps(dict(protocol=hello.protocolVersion, tools=len(tools), rules=len(ids), forest=forest['total'],
                          locales=['RU', 'EN'], rejected=4, unchanged=before)))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('distribution', type=Path)
    asyncio.run(asyncio.wait_for(check(parser.parse_args().distribution.resolve()), timeout=45))
