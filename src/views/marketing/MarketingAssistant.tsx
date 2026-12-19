import {
  createContext, useCallback, useContext, useEffect, useLayoutEffect, useReducer,
  useRef, useState, type ReactNode,
} from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowUp, RotateCcw, X } from 'lucide-react';
import {
  conversation, enquiries, fields, initial, paths, prompt, questionFor, steps, unavailable, welcome,
  type Customer, type Enquiry, type EnquiryType,
} from './assistant';
import { viewPlans } from './publicKnowledge';
import './assistant.css';
import { PublicPlans, rates, usePublicPlans } from './PublicPlans';
import { reportMarketingLead } from '../../services/marketingAnalytics';
import { createRequestId } from '../../utils/requestId';
import { marketingOnly } from '../../config/frontendMode';

type Open = (type: EnquiryType, details?: Partial<Enquiry>) => void;
const AssistantContext = createContext<Open | null>(null);
export function useAssistant() {
  const open = useContext(AssistantContext);
  if (!open) throw new Error('Missing marketing assistant provider');
  return open;
}

export function MarketingAssistant({ children }: { children: ReactNode }) {
  if (marketingOnly) {
    const open: Open = type => {
      const intent = type === 'Contact sales' ? 'sales' : type === 'Book a demo' ? 'demo' : 'support';
      window.location.assign('/contact?type=' + intent);
    };
    return <AssistantContext.Provider value={open}>{children}</AssistantContext.Provider>;
  }
  return <FullMarketingAssistant>{children}</FullMarketingAssistant>;
}

function FullMarketingAssistant({ children }: { children: ReactNode }) {
  const panel = useRef<HTMLDialogElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const previousExchangeCount = useRef(0);
  const history = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLDivElement>(null);
  const [visible, show] = useState(false);
  const [state, dispatch] = useReducer(conversation, initial);
  const [question, setQuestion] = useState('');
  const [askingInForm, setAskingInForm] = useState(false);
  const [selection, select] = useState<string>();
  const [delivery, setDelivery] = useState<{ status: 'idle' | 'sending' | 'error' | 'sent'; reference?: string }>({ status: 'idle' });
  const sending = useRef(false);
  const submission = useRef<{ signature: string; id: string } | null>(null);
  const { plans, status, refresh } = usePublicPlans();
  const reduced = useReducedMotion();
  const { customer, draft, index, error, exchanges, direct } = state;
  const flow = draft ? steps(draft.type) : [];
  const field = flow[index];
  const latest = exchanges.at(-1);
  const followUp = latest?.followUp;
  const complete = draft && !field;
  const comparing = !draft && latest?.pricing === true;
  const selected = plans.find(plan => plan.code === (draft ? draft.planCode : selection));

  async function sendEnquiry() {
    if (!draft || sending.current || delivery.status === 'sent') return;
    const signature = JSON.stringify(draft);
    if (submission.current?.signature !== signature) submission.current = { signature, id: createRequestId() };
    sending.current = true;
    setDelivery({ status: 'sending' });
    try {
      const result = await enquiries.submit(draft, submission.current!.id);
      if (!result.reference) throw new Error('Missing reference');
      if (draft.type === 'Book a demo' || draft.type === 'Contact sales') reportMarketingLead();
      setDelivery({ status: 'sent', reference: result.reference });
    } catch {
      setDelivery({ status: 'error' });
    } finally {
      sending.current = false;
    }
  }

  useEffect(() => {
    if (visible && (latest?.pricing || (draft && customer === 'new'))) refresh();
  }, [visible, latest, draft?.type, customer, refresh]);
  useEffect(() => {
    if (status !== 'ready') return;
    if (selection && !plans.some(plan => plan.code === selection)) select(undefined);
    if (draft?.planCode && !selected) dispatch({ kind: 'selectPlan' });
  }, [status, plans, selection, selected, draft?.planCode]);

  const open = useCallback((type?: EnquiryType, details?: Partial<Enquiry>) => {
    if (sending.current) return;
    if (type === 'Book a demo' || type === 'Contact sales') {
      window.location.assign('/contact?type=' + (type === 'Book a demo' ? 'demo' : 'sales'));
      return;
    }
    if (type) {
      setDelivery({ status: 'idle' });
      submission.current = null;
      dispatch({ kind: 'open', type, details });
      setQuestion('');
    }
    if (!panel.current?.open) panel.current?.showModal();
    show(true);
  }, []);

  const reveal = useCallback((showAnswer = false) => {
    const log = history.current;
    const target = current.current;
    if (!log || !target) return;
    const latestAnswer = showAnswer && log.querySelector<HTMLElement>('.bq-latest-answer');
    log.scrollTop = (latestAnswer ? latestAnswer.offsetTop : target.offsetTop) - 12;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== target && target.contains(active)) {
      const bounds = log.getBoundingClientRect();
      const control = active.getBoundingClientRect();
      if (control.bottom > bounds.bottom - 8) log.scrollTop += control.bottom - bounds.bottom + 8;
      else if (control.top < bounds.top) log.scrollTop += control.top - bounds.top - 8;
    }
  }, []);

  useLayoutEffect(() => {
    if (!visible) return;
    const target = current.current;
    if (complete || error) target?.focus({ preventScroll: true });
    if (error) target?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus({ preventScroll: true });
  }, [visible, customer, draft?.type, index, complete, error]);

  useLayoutEffect(() => {
    if (!visible) return;
    const newAnswer = exchanges.length > previousExchangeCount.current;
    previousExchangeCount.current = exchanges.length;
    reveal(newAnswer);
  }, [visible, customer, draft?.type, index, exchanges.length, reveal]);

  useLayoutEffect(() => {
    const input = composer.current;
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 112) + 'px';
  }, [question, visible]);

  // Mobile keyboards can shrink the visual viewport without changing 100dvh.
  useEffect(() => {
    const viewport = window.visualViewport;
    const dialog = panel.current;
    if (!visible || !viewport || !dialog) return;
    let frame = 0;
    const scheduleReveal = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const log = history.current;
        const active = document.activeElement;
        if (!log || !(active instanceof HTMLElement) || !log.contains(active)) return;
        const bounds = log.getBoundingClientRect();
        const control = active.getBoundingClientRect();
        const form = active.closest('form');
        const next = form?.querySelector('button[type=submit]')?.getBoundingClientRect();
        if (next && next.bottom - control.top < bounds.height - 16 && next.bottom > bounds.bottom - 8) {
          log.scrollTop += next.bottom - bounds.bottom + 8;
        } else if (control.bottom > bounds.bottom - 8) log.scrollTop += control.bottom - bounds.bottom + 8;
        else if (control.top < bounds.top) log.scrollTop += control.top - bounds.top - 8;
      });
    };
    const observer = new ResizeObserver(scheduleReveal);
    if (history.current) observer.observe(history.current);
    const resize = () => {
      // Fit the visible area directly. Do not subtract keyboard space twice.
      dialog.style.setProperty('--bq-viewport-height', viewport.height + 'px');
      dialog.style.setProperty('--bq-viewport-top', viewport.offsetTop + 'px');
      scheduleReveal();
    };
    resize();
    viewport.addEventListener('resize', resize);
    viewport.addEventListener('scroll', resize);
    dialog.addEventListener('focusin', scheduleReveal);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', resize);
      viewport.removeEventListener('scroll', resize);
      dialog.style.removeProperty('--bq-viewport-height');
      dialog.style.removeProperty('--bq-viewport-top');
      dialog.removeEventListener('focusin', scheduleReveal);
    };
  }, [visible, reveal]);

  const inputProps = draft && field ? {
    id: 'bq-answer',
    name: field,
    value: draft[field],
    maxLength: fields[field].max,
    placeholder: fields[field].hint,
    required: !(field === 'message' && draft.type === 'Contact sales'),
    'aria-invalid': !!error,
    'aria-describedby': error ? 'bq-error' : field === 'message' ? 'bq-privacy' : undefined,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      dispatch({ kind: 'edit', field, value: event.target.value }),
  } : undefined;

  const renderExchanges = (include: (turn: typeof exchanges[number]) => boolean) => exchanges.map((turn, i) => {
    if (!include(turn)) return null;
    const inForm = !!draft && turn.flow === state.flowSequence;
    return <motion.div
      key={i}
      className={turn === latest ? 'bq-latest-answer' : undefined}
      initial={reduced ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
    >
      <p className="bq-question">{turn.question}</p>
      <p>{turn.answer}</p>
      {inForm && turn === latest && <>
        {turn.pricing && <PublicPlans compact selected={selected?.code} />}
        <div className="bq-actions bq-answer-actions">
          {turn.followUp && <button type="button" onClick={() => dispatch({ kind: 'ask', question: turn.followUp! })}>
            {turn.followUp}
          </button>}
          <button type="button" onClick={() => {
            const target = current.current;
            (target?.querySelector<HTMLElement>('input, textarea, .bq-back') ?? target)?.focus();
          }}>Continue enquiry</button>
        </div>
      </>}
    </motion.div>;
  });

  return <AssistantContext.Provider value={open}>
    {children}
    <button className="bq-launch" title="Ask BuffetQR" aria-label="Open BuffetQR Assistant"
      aria-haspopup="dialog" aria-expanded={visible} onClick={() => open()}>
      <img src="/mark.svg" width="27" height="27" alt="" />
    </button>
    <dialog className="bq-assistant" ref={panel} aria-labelledby="bq-title" data-visible={visible}
      onAnimationEnd={event => {
        if (event.target === event.currentTarget && event.animationName === 'bq-dialog-close' && !visible) panel.current?.close();
      }}
      onCancel={event => { event.preventDefault(); show(false); }}
      onClick={event => { if (event.target === event.currentTarget) show(false); }}>
      <div className="bq-shell">
        <div className="bq-heading">
          <button aria-label="Close assistant" onClick={() => show(false)}><X size={21} /></button>
          <h2 id="bq-title">BuffetQR Assistant</h2>
          <button aria-label="New conversation" title="New conversation" onClick={() => {
            if (sending.current) return;
            setDelivery({ status: 'idle' });
            submission.current = null;
            dispatch({ kind: 'reset' });
            select(undefined);
            setQuestion('');
          }}><RotateCcw size={18} /></button>
        </div>
        <div className="bq-history" ref={history}>
          {!direct && <>
            <p>{welcome}</p>
            <p>{prompt}</p>
            {customer && <>
              <p className="bq-question">{paths[customer].label}</p>
              <p>{paths[customer].response}</p>
            </>}
          </>}
          {renderExchanges(turn => !draft || turn.flow !== state.flowSequence)}
          {draft && <>
            <p className="bq-question">{draft.type}</p>
            {flow.slice(0, index).map(key => <div key={key}>
              {renderExchanges(turn => turn.flow === state.flowSequence && Math.min(turn.step ?? 0, index) === flow.indexOf(key))}
              <p>{questionFor(key, draft.type)}</p>
              <p className="bq-question">{draft[key] || 'Skipped'}</p>
            </div>)}
            {renderExchanges(turn => turn.flow === state.flowSequence && Math.min(turn.step ?? 0, index) === index)}
          </>}
          <AnimatePresence mode="wait" initial={false}>
          <motion.div
            className="bq-current"
            ref={current}
            tabIndex={-1}
            aria-live="polite"
            key={[customer, draft?.type, index].join('-')}
            initial={reduced ? false : { opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? undefined : { opacity: 0, y: -3 }}
            transition={{ duration: reduced ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            {!customer ? <div className="bq-actions">
              {(['new', 'existing'] as Customer[]).map(choice =>
                <button key={choice} onClick={() => dispatch({ kind: 'identify', customer: choice })}>
                  {paths[choice].label}
                </button>)}
            </div> : !draft ? <>
              {comparing && <PublicPlans compact selected={selected?.code}
                onSelect={code => select(code === selection ? undefined : code)} />}
              <div className="bq-actions">
                <button onClick={() => composer.current?.focus()}>Ask a question</button>
                {followUp && followUp !== viewPlans && (
                  <button onClick={() => dispatch({ kind: 'ask', question: followUp })}>{followUp}</button>
                )}
                {!comparing && (
                  <button onClick={() => dispatch({ kind: 'ask', question: viewPlans })}>{viewPlans}</button>
                )}
                {paths[customer].choices.map(type => <button key={type} onClick={() => {
                  setQuestion('');
                  dispatch({ kind: 'choose', type, planCode: customer === 'new' ? selected?.code : undefined });
                }}>{type}</button>)}
              </div>
              {customer === 'existing' && <a href="/restaurant/login">Restaurant login</a>}
            </> : field ? (
              <form noValidate autoComplete="off" onSubmit={event => {
                event.preventDefault();
                dispatch({ kind: 'advance', field });
              }}>
                <span className="bq-step">Step {index + 1} of {flow.length}</span>
                <label htmlFor="bq-answer">{questionFor(field, draft.type)}</label>
                {field === 'message' && <small id="bq-privacy">Leave out passwords, OTPs and payment details.</small>}
                {field === 'message'
                  ? <textarea {...inputProps} rows={4} />
                  : <input {...inputProps} type={fields[field].input} />}
                {error && <small role="alert" id="bq-error">{error}</small>}
                <button className="bq-primary" type="submit">Continue</button>
              </form>
            ) : (
              <div className="bq-review">
                {selected && <p>Plan of interest: {selected.name} · {rates(selected)}</p>}
                {delivery.status === 'sent' ? <div className="bq-confirmation" role="status">
                  <strong>Enquiry received</strong>
                  <p>Thank you. The BuffetQR team has received your enquiry.</p>
                  <small>Reference {delivery.reference}</small>
                  {draft.type === 'Book a demo' && <p>Your demo appointment is not yet confirmed.</p>}
                </div> : <>
                  <small>Your contact details will be emailed to the BuffetQR team.</small>
                  <button className="bq-primary" type="button" aria-busy={delivery.status === 'sending'} disabled={delivery.status === 'sending'} onClick={sendEnquiry}>
                    {delivery.status === 'sending' ? 'Submitting…' : delivery.status === 'error' ? 'Retry submission' : 'Submit enquiry'}
                  </button>
                  {delivery.status === 'error' && <p className="bq-delivery-error" role="alert">{unavailable}</p>}
                </>}
              </div>
            )}
            {customer && delivery.status !== 'sending' && delivery.status !== 'sent' && <button className="bq-back" onClick={() => {
              setQuestion('');
              dispatch({ kind: 'back' });
            }}>Back</button>}
          </motion.div>
          </AnimatePresence>
        </div>
        {draft && field && !askingInForm ? (
          <button className="bq-ask-toggle" type="button" onClick={() => setAskingInForm(true)}>Ask a question</button>
        ) : <form className="bq-compose" onSubmit={event => {
          event.preventDefault();
          if (!question.trim()) return;
          dispatch({ kind: 'ask', question });
          setQuestion('');
          setAskingInForm(false);
        }}>
          <textarea ref={composer} aria-label="Ask a product question" value={question} maxLength={400} rows={1} autoComplete="off"
            onChange={event => setQuestion(event.target.value)} placeholder="Ask about BuffetQR…"
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                event.preventDefault();
                if (question.trim()) event.currentTarget.form?.requestSubmit();
              }
            }} />
          <button type="submit" disabled={!question.trim()} aria-label="Ask question"><ArrowUp size={19} /></button>
          {draft && field && <button className="bq-compose-close" type="button" aria-label="Return to enquiry" onClick={() => setAskingInForm(false)}><X size={16} /></button>}
        </form>}
      </div>
    </dialog>
  </AssistantContext.Provider>;
}
