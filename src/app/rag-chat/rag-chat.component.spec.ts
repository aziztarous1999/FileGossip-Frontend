import { async, ComponentFixture, TestBed } from '@angular/core/testing';

import { RagChatComponent } from './rag-chat.component';

describe('RagChatComponent', () => {
  let component: RagChatComponent;
  let fixture: ComponentFixture<RagChatComponent>;

  beforeEach(async(() => {
    TestBed.configureTestingModule({
      declarations: [ RagChatComponent ]
    })
    .compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(RagChatComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
