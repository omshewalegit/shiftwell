"""Production acceptance run. Uses disposable sessions, fictional input, and one new checkpoint."""
import os, json, csv, io, time, sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

URL=os.getenv('PLANNER_URL','https://shiftwell-ops-planner.pointyhaven16.chatgpt.site/')
OUT=Path(os.getenv('EVIDENCE','test-results'))
OUT.mkdir(parents=True,exist_ok=True)
TLS=os.getenv('QA_ALLOW_PROXY_CERT')=='1'
results=[]
def passed(name):
    results.append(name)
    print("PASS",name,flush=True)
def context(browser,width=1440,height=960):
    return browser.new_context(viewport={'width':width,'height':height},accept_downloads=True,ignore_https_errors=TLS,timezone_id='Asia/Kolkata')
def act(page,action):
    return page.locator('[data-act="'+action+'"]').first
def click(page,action):
    scope=page.locator('dialog[open]')
    act(scope if scope.count() else page,action).click(timeout=6000)
def submit(page):
    page.locator('#form button[type=submit]').click(timeout=6000)
def shot(page,name):
    page.evaluate("document.fonts.ready")
    page.screenshot(path=str(OUT/(name+'.png')),animations='disabled')
def opened(ctx,errors,metrics):
    page=ctx.new_page()
    page.set_default_timeout(10000)
    page.on('pageerror',lambda err:errors.append(str(err)[:120]))
    page.on('console',lambda msg:errors.append(msg.text[:120]) if msg.type=='error' else None)
    page.on('response',lambda r:metrics.append([r.request.method,r.status]) if '/api/workspace' in r.url else None)
    res=page.goto(URL,timeout=45000)
    assert res.status==200
    expect(page.locator('h1')).to_have_text('Monthly roster')
    return page
def seats(page,n):
    expect(page.locator('.metric').nth(2).locator('b')).to_have_text(str(n))
    expect(page.locator('.metric').nth(1)).to_contain_text(str(1285-n)+' of 1285')
def storage(page):
    return page.evaluate("JSON.parse(localStorage.getItem('shiftwell-v1'))")
def layout(page):
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"),page.viewport_size
    assert page.evaluate("!document.querySelector('#modal[open]') || document.querySelector('#modal').scrollWidth<=document.querySelector('#modal').clientWidth+1")
def review(b):
    ctx=context(b)
    p=opened(ctx,errors,metrics)
    seats(p,1);layout(p);shot(p,'roster')
    expect(p.locator('.grid tbody tr')).to_have_count(40)
    expect(p.locator('.grid tbody td')).to_have_count(1240)
    passed('Company roster and exact initial demand')
    click(p,'balance')
    expect(p.locator('#modal tbody tr')).to_have_count(40)
    assert p.locator('#modal tbody tr td:nth-child(3)').evaluate_all('cells=>cells.reduce((n,c)=>n+Number(c.textContent),0)')==1284
    click(p,'close')
    passed('Workload reconciles to 1,284 scheduled shifts')
    click(p,'nav:Team')
    for tab,count in [('Employees',40),('Brands',25),('Processes',4),('Pods',4)]:
        click(p,'tab:'+tab)
        expect(p.locator('.list tbody tr')).to_have_count(count)
    click(p,'pod:p0');expect(p.locator('.context')).to_contain_text('Priya Kulkarni')
    expect(p.locator('.grid tbody tr')).to_have_count(12)
    click(p,'employee:e0');expect(p.locator('#modal')).to_contain_text('Weekly off')
    expect(p.locator('#modal')).to_contain_text('Bloom & Co');click(p,'close')
    passed('Team master data, pod lead filter and individual month')
    click(p,'nav:Rules')
    p.locator('[data-filter=brand]').select_option('b20')
    expect(p.locator('.list')).to_contain_text('Sat 9 Jan · 3')
    click(p,'edit:rules:r35')
    expect(p.locator('[name=amount]')).to_have_value('3')
    click(p,'close')
    click(p,'nav:Coverage')
    p.locator('[data-filter=brand]').select_option('b0')
    expect(p.locator('.grid tbody tr')).to_have_count(2)
    for day in ['03','14','26']:
        expect(act(p,'duty:r0:2027-01-'+day)).to_have_text('1/1')
        expect(act(p,'duty:r1:2027-01-'+day)).to_have_text('–')
    shot(p,'coverage')
    p.reload()
    expect(p.locator('h1')).to_have_text('Coverage')
    passed('Direct hash route reload')
    click(p,'clear')
    p.locator('[data-filter=proc]').select_option('q0')
    expect(p.locator('.grid tbody tr')).to_have_count(25)
    click(p,'gaps');expect(p.locator('.grid tbody tr')).to_have_count(1)
    passed('Brand and process calendars, Sunday, holiday, date override and gap filter')
    click(p,'nav:Roster')
    before=storage(p)
    click(p,'generate');submit(p);seats(p,1)
    assert storage(p)['months']==before['months']
    click(p,'day:e0:2027-01-07');click(p,'leave:e0:2027-01-07')
    expect(p.locator('#impact')).to_contain_text('2 scheduled shifts')
    shot(p,'impact');submit(p);seats(p,3)
    click(p,'duty:r0:2027-01-07')
    expect(p.locator('#modal')).to_contain_text('Planned leave')
    expect(p.locator('#modal')).to_contain_text('Naina Sharma')
    assert not p.locator('[data-act="assign:r0:2027-01-07:e0"]').count()
    click(p,'repair:2027-01-07')
    expect(p.locator('#modal')).to_contain_text('2 assignments added')
    shot(p,'repair');submit(p);seats(p,1)
    after=storage(p)
    for day,plan in before['months']['2027-01'].items():
        if day!='2027-01-07': assert after['months']['2027-01'][day]==plan
    expect(act(p,'day:e0:2027-01-07')).to_have_text('L')
    passed('Regeneration, multi-duty leave and isolated one-day repair')
    click(p,'final');expect(p.locator('#modal')).to_contain_text('blocked')
    click(p,'duty:r42:2027-01-19')
    expect(p.locator('#modal')).to_contain_text('short by 1')
    assert not p.locator('#modal [data-act^="assign:"]').count()
    shot(p,'shortage');click(p,'repair:2027-01-19')
    expect(p.locator('#modal')).to_contain_text('No assignments would change')
    click(p,'close')
    passed('Impossible allocation, busy backups and blocked finalization')
    click(p,'nav:Team')
    p.locator('#search').fill('Yash')
    expect(p.locator('.list tbody tr')).to_have_count(1)
    click(p,'edit:people:e29');p.locator('[name=skills][value=q0]').check();submit(p)
    click(p,'nav:Roster');click(p,'issues');click(p,'duty:r42:2027-01-19')
    click(p,'assign:r42:2027-01-19:e29')
    seats(p,0);click(p,'final')
    expect(p.locator('.pagehead .pill')).to_have_text('Final')
    p.reload();seats(p,0)
    expect(p.locator('.pagehead .pill')).to_have_text('Final')
    passed('Manual qualification, assignment, approval and persistent reload')
    for kind in ['roster','coverage']:
        click(p,'export')
        with p.expect_download() as dl: click(p,'csv:'+kind)
        download=dl.value
        assert 'final' in download.suggested_filename
        rows=list(csv.DictReader(io.StringIO(download.path().read_text(encoding='utf-8-sig'))))
        if kind=='roster':
            assert len(rows)==1240
            row=next(r for r in rows if r['Employee']=='Yash Verma' and r['Date']=='2027-01-19')
            assert 'Drift Shoes' in row['AM'] and row['PM']
        else:
            assert len(rows)==1457 and sum(int(r['Filled']) for r in rows)==1285
            assert all(r['Missing']=='0' for r in rows)
    passed('Both CSV downloads reconciled with saved assignments')
    click(p,'nav:Coverage');click(p,'duty:r42:2027-01-19')
    click(p,'remove:r42:2027-01-19:e29')
    seats(p,1);expect(p.locator('.pagehead .pill')).to_have_text('Draft')
    click(p,'assign:r42:2027-01-19:e29');seats(p,0)
    click(p,'nav:Rules');click(p,'edit:rules:r0')
    p.locator('[name=min]').fill('99');submit(p)
    click(p,'nav:Roster')
    expect(p.locator('.metric').nth(2).locator('b')).to_have_text('3038')
    click(p,'undo');seats(p,0)
    passed('Manual release, automatic reopening, impossible minimum and undo')
    click(p,'nav:Time off')
    click(p,'leave')
    p.locator('[name=start]').fill('2027-01-07');p.locator('[name=kind]').select_option('Comp-off')
    submit(p);expect(p.locator('#error')).to_contain_text('Existing time off')
    click(p,'close')
    click(p,'edit:time:e0:2027-01-07');click(p,'clearleave:e0:2027-01-07');submit(p)
    assert '2027-01-07' not in storage(p)['people']['e0']['time']
    click(p,'nav:Roster');click(p,'prev');expect(p.locator('#period')).to_have_value('2026-12')
    click(p,'next');click(p,'next');click(p,'generate');submit(p)
    p.reload();expect(p.locator('#period')).to_have_value('2027-02')
    expect(p.locator('.grid tbody td')).to_have_count(1120)
    click(p,'nav:Time off');click(p,'leave')
    p.locator('[name=start]').fill('2027-01-30');p.locator('[name=end]').fill('2027-02-02');submit(p)
    final=storage(p)
    for d in ['2027-01-30','2027-01-31','2027-02-01','2027-02-02']:
        assert final['people']['e0']['time'][d]=='Planned leave'
        assert all('e0' not in ids for ids in final['months'][d[:7]][d].values())
    passed('Overlapping time off prevented, cancellation, year boundary, cross-month absence')
    ctx.close()
def small_screens(b):
    for width,height in [(768,1024),(390,844),(320,700)]:
        ctx=context(b,width,height);p=opened(ctx,errors,metrics)
        layout(p);shot(p,'width-'+str(width))
        assert p.evaluate("document.querySelector('nav').scrollWidth<=document.querySelector('nav').clientWidth+1")
        assert p.locator('nav button').count()==5
        click(p,'day:e0:2027-01-07');layout(p)
        click(p,'leave:e0:2027-01-07');layout(p);submit(p);seats(p,3)
        click(p,'duty:r0:2027-01-07');layout(p);click(p,'repair:2027-01-07');layout(p);submit(p)
        seats(p,1)
        for v in ['Coverage','Rules','Time off','Team']:
            click(p,'nav:'+v);layout(p)
        click(p,'edit:people:e0');layout(p)
        ctx.close();passed('Layout and repair at '+str(width)+'px')
def checkpoint(b):
    ctx=context(b);p=opened(ctx,errors,metrics)
    durations=[];starts={}
    def start(request):
        if '/api/workspace' in request.url:starts[request.method]=time.perf_counter()
    def finish(request):
        if '/api/workspace' in request.url:durations.append(round((time.perf_counter()-starts[request.method])*1000))
    p.on('request',start);p.on('requestfinished',finish)
    click(p,'cloud');click(p,'sync:new');submit(p)
    expect(p.locator('#modal')).to_contain_text('Saved revision 1',timeout=22000)
    click(p,'close')
    click(p,'day:e0:2027-01-07');click(p,'leave:e0:2027-01-07');submit(p);click(p,'close')
    click(p,'cloud');click(p,'sync:save');submit(p)
    expect(p.locator('#modal')).to_contain_text('Saved revision 2',timeout=22000)
    click(p,'close');click(p,'undo');seats(p,1)
    p.reload()
    click(p,'cloud');click(p,'sync:load');submit(p);seats(p,3)
    click(p,'cloud');click(p,'sync:delete');submit(p)
    expect(p.locator('dialog')).not_to_be_visible(timeout=20000)
    assert p.evaluate("localStorage.getItem('shiftwell-checkpoint-v1')===null")
    assert metrics==[['PUT',201],['PUT',200],['GET',200],['DELETE',200]],metrics
    print('Request durations in ms for create, update, read, delete',durations)
    ctx.close();passed('Server checkpoint create, update, restore and delete')
def recovery(b):
    ctx=context(b);p=opened(ctx,errors,metrics)
    p.evaluate("localStorage.setItem('shiftwell-v1','invalid data')")
    p.reload();expect(p.locator('main')).to_contain_text('failed validation')
    assert p.evaluate("localStorage.getItem('shiftwell-v1')")== 'invalid data'
    click(p,'help');click(p,'reset');submit(p);seats(p,1)
    assert len(storage(p)['people'])==40
    passed('Damaged browser storage protected until explicit reset')
    other=opened(ctx,errors,metrics)
    click(p,'day:e0:2027-01-07');click(p,'leave:e0:2027-01-07');submit(p)
    seats(other,3);assert storage(other)==storage(p)
    click(p,'close');click(p,'undo');seats(other,1)
    passed('Two tabs receive leave and undo events')
    click(p,'nav:Team');click(p,'edit:people:e0')
    p.locator('[name=slots][value=AM]').uncheck()
    p.locator('[name=start]').fill('2027-01-15')
    submit(p)
    assert not any('e0' in people for people in storage(p)['months']['2027-01']['2027-01-07'].values())
    click(p,'undo');click(p,'nav:Roster');seats(p,1)
    passed('Availability and employment updates revoke invalid duties')
    ctx.close()
if __name__=='__main__':
    errors,metrics=[],[]
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN') or None)
        print('Chromium',browser.version,'target',URL,'proxy certificate exception',TLS,flush=True)
        try:
            review(browser);small_screens(browser);recovery(browser);checkpoint(browser)
            assert not errors,errors
            passed('No browser console errors or uncaught exceptions')
        finally:
            print('Completed checks',len(results),'API requests',metrics,'console errors',errors,flush=True)
            browser.close()

