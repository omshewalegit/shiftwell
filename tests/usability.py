"""Real Chromium rendering, axe checks and browser-local scaling against the public client."""
from browser import context,opened,click,OUT,TLS
from playwright.sync_api import sync_playwright
import statistics,os,json,subprocess
from pathlib import Path

def accessibility(p):
    p.evaluate(Path('node_modules/axe-core/axe.min.js').read_text(encoding='utf8'))
    failed=0
    for view in ['Roster','Shortage','Coverage','Team','Rules','Time off']:
        if view=='Shortage':click(p,'duty:r42:2027-01-19')
        else:click(p,'nav:'+view)
        issues=p.evaluate("""async()=> (await axe.run(document,{runOnly:{type:'tag', values:['wcag2a','wcag2aa','wcag21aa','wcag21a']}})).violations.map(v=>[v.id,v.impact,v.nodes.length,v.nodes[0].target,v.nodes[0].failureSummary.slice(0,250)])""")
        print('axe',view,json.dumps(issues),flush=True)
        failed+=len(issues)
        if view=='Shortage':click(p,'close')
    return failed

def performance(p):
    print('people,visible_rows,build_grid_ms,generate_and_audit_ms,write_local_ms',flush=True)
    for size in (30,50,100,200,500):
        sample=json.loads(subprocess.check_output(['node','tests/scale.cjs',str(size)]))
        p.evaluate("""s=>{db=s;month='2027-01';view='Roster';filter={};gridPage=0;undo=null}""",sample)
        times=p.evaluate("""()=>{const records=[];for(let i=0;i<4;i++){
        const a=performance.now();db.months[month]=generate(db,month);const review=Planner.audit(db,month)
        const b=performance.now();render();document.querySelector('tbody tr:last-child').getBoundingClientRect()
        const c=performance.now();save();const d=performance.now()
        if(!saved||review.errors.length)throw Error('Unexpected storage or audit failure')
        if(i>0)records.push([c-b,b-a,d-c])
        }return records}""")
        count=p.locator('.grid tbody tr').count()
        assert count==min(size,60)
        if size>60:
            click(p,'page:forward')
            assert p.locator('.grid tbody tr').count()==min(60,size-60)
        print(size,count,*[round(statistics.median(xs),2) for xs in zip(*times)],sep=',',flush=True)

if __name__=='__main__':
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN') or None)
        ctx=context(b);errors=[];p=opened(ctx,errors,[])
        print('Chromium',b.version,'proxy certificate exception',TLS)
        violations=accessibility(p)
        performance(p)
        print('console errors',errors)
        b.close()
        assert violations==0 and not errors

