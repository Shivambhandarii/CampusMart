"""Requires running local API, web, Firebase demo emulators and Python Playwright."""
from playwright.sync_api import sync_playwright
import os
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROME_BIN'),args=['--disable-dev-shm-usage'])
 p=b.new_page(viewport={'width':1440,'height':960})
 p.set_default_timeout(10000)
 p.on('response',lambda r: print(r.status,r.url.split('?')[0]) if r.status>=400 else None)
 p.on('pageerror',lambda e: print(str(e)[:130]))
 p.goto('http://localhost:3000')
 def click(label):p.get_by_role('button',name=label).click()
 p.get_by_text('Welcome to CampusMart').wait_for()
 p.evaluate('document.fonts.ready')
 if os.getenv('CAPTURE'):p.screenshot(path='/tmp/laptop.png')
 p.set_viewport_size({'width':390,'height':844})
 if os.getenv('CAPTURE'):p.screenshot(path='/tmp/mobile.png')
 url=os.getenv('CM_TEST_API','http://localhost:4000/v1/')
 headers={'Origin':'http://localhost:3000'}
 assert p.request.post(url+'link',headers={'Origin':'https://other.invalid'},data={'email':'newstudent@campus.test'}).status==403
 assert p.request.post(url+'link',headers=headers,data={'email':'someone@campus.test.evil'}).status==202
 click('Verify my account')
 p.get_by_label('Institute email').fill('newstudent@campus.test')
 click('Send sign-in link')
 p.get_by_text('Check your inbox').wait_for()
 assert p.request.post(url+'link',headers=headers,data={'email':'newstudent@campus.test'}).status==202
 codes=p.request.get('http://127.0.0.1:9099/emulator/v1/projects/demo-campusmart/oobCodes').json()['oobCodes']
 assert len(codes)==1
 p.goto(codes[0]['oobLink'])
 p.get_by_label('Institute email').fill('newstudent@campus.test')
 click('Finish verification')
 click('Agree & continue')
 p.get_by_label('Display name').fill('Aditi')
 click('Save profile')
 p.get_by_text('Welcome, Aditi!').wait_for()
 p.reload()
 p.get_by_text('Welcome, Aditi!').wait_for()
 assert p.request.post(url+'logout',headers=headers,data={}).status==403
 click('Sign out')
 p.get_by_text('Welcome to CampusMart').wait_for()
 assert p.request.get(url+'me',headers=headers).status==401
 print('Email link, profile, session reload and sign-out passed')
