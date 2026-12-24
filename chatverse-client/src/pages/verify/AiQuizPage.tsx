import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Bot, CheckCircle2, XCircle, Clock, Loader2 } from 'lucide-react'
import { ageApi } from '../../api'
import Button from '../../components/ui/Button'
import Card from '../../components/ui/Card'
import Badge from '../../components/ui/Badge'

/**
 * Maturity quiz (age gate 3).
 *
 * The question bank and the answer key now live on the SERVER
 * (ChatVerse.API/Services/Age/MaturityQuizBank.cs). They used to be in
 * this file — so the correct answers shipped in the JS bundle and the
 * page POSTed its own finalScore, which anyone could set to 100. Now:
 *   1. POST /age/ai-quiz/start  → questions + options (no answers)
 *   2. POST /age/ai-quiz/submit → our picks; the server grades.
 *
 * Categories: L = legal, F = financial, C = civic, S = situational, H = health
 */
type ServedQuestion = { question: string; options: string[]; category: string }
type QuizSession = {
  sessionRef: string
  secondsPerQuestion: number
  passPercent: number
  questions: ServedQuestion[]
}

export default function AiQuizPage() {
  const navigate = useNavigate()

  const [quiz, setQuiz] = useState<QuizSession | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    ageApi.startAiQuiz()
      .then((r) => {
        if (cancelled) return
        const d = r.data?.data as QuizSession | undefined
        if (!d?.sessionRef || !d.questions?.length) throw new Error('empty quiz')
        setQuiz(d)
        answersRef.current = Array(d.questions.length).fill(null)
        setAnswers(answersRef.current)
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err?.response?.data?.error ?? 'Could not start the quiz. Try again later.')
      })
    return () => { cancelled = true }
  }, [])

  const total = quiz?.questions.length ?? 0
  const secondsPerQuestion = quiz?.secondsPerQuestion ?? 10
  const PASS_PERCENT = quiz?.passPercent ?? 70

  const [idx, setIdx] = useState(0)
  // Picks live in a ref as well as state: the timer and the "advance
  // after pick" timeout run from older renders, and reading state there
  // used to drop the LAST answer (it was never counted).
  const answersRef = useRef<(number | null)[]>([])
  const [answers, setAnswers] = useState<(number | null)[]>([])
  const [timeLeft, setTimeLeft] = useState(secondsPerQuestion)
  const [done, setDone] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<{ passed: boolean; attemptsRemaining: number; message: string } | null>(null)

  /* Per-question countdown */
  useEffect(() => {
    if (done || !quiz) return
    setTimeLeft(secondsPerQuestion)
    const t = window.setInterval(() => {
      setTimeLeft((s) => {
        if (s <= 1) {
          window.clearInterval(t)
          advance()
          return 0
        }
        return s - 1
      })
    }, 1000)
    return () => window.clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, done, quiz])

  const pick = (optIdx: number) => {
    if (done) return
    const next = [...answersRef.current]
    next[idx] = optIdx
    answersRef.current = next
    setAnswers(next)
    // Small UX delay so the user sees the choice register, then advance.
    window.setTimeout(advance, 200)
  }

  const advance = () => {
    if (idx + 1 < total) {
      setIdx(idx + 1)
    } else {
      submitResults()
    }
  }

  const submitResults = async () => {
    if (submitting || done || !quiz) return
    setSubmitting(true)
    setDone(true)

    try {
      const res = await ageApi.submitAiQuiz({
        sessionRef: quiz.sessionRef,
        answers: answersRef.current,
      })
      const data = res.data.data
      setResult({
        passed: !!data.passed,
        attemptsRemaining: data.attemptsRemaining ?? 0,
        message: data.message ?? '',
      })
    } catch (err: any) {
      setResult({
        passed: false,
        attemptsRemaining: 0,
        message: err.response?.data?.error ?? 'Failed to submit. Try again later.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  /* Result view */
  if (result) {
    return (
      <div className="h-full overflow-y-auto bg-[var(--color-bg)] text-[var(--color-fg)]">
        <div className="max-w-md mx-auto px-6 py-12 text-center">
          <div className={`inline-flex items-center justify-center w-16 h-16 rounded-full border mb-5
            ${
              result.passed
                ? 'bg-[var(--color-success-soft)] border-[var(--color-success-border)] text-[var(--color-success-fg)]'
                : 'bg-[var(--color-warning-soft)] border-[var(--color-warning-border)] text-[var(--color-warning-fg)]'
            }`}>
            {result.passed ? <CheckCircle2 size={26} /> : <XCircle size={26} />}
          </div>
          <h2 className="text-2xl font-semibold tracking-tight mb-2">
            {result.passed ? 'Passed!' : 'Didn\'t pass'}
          </h2>
          <p className="text-sm text-[var(--color-fg-faint)] mb-6 leading-relaxed">
            {result.message}
          </p>
          {result.passed ? (
            <Button fullWidth size="lg" onClick={() => navigate('/verify/document')}>
              Continue to last step
            </Button>
          ) : (
            <Button
              fullWidth
              size="lg"
              variant="subtle"
              onClick={() => navigate('/profile')}
            >
              Back to profile
            </Button>
          )}
          {!result.passed && result.attemptsRemaining > 0 && (
            <p className="mt-3 text-xs text-[var(--color-fg-mute)]">
              Try again after the cooldown ({result.attemptsRemaining} attempts remaining).
            </p>
          )}
        </div>
      </div>
    )
  }

  if (!quiz) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-3 bg-[var(--color-bg)] text-[var(--color-fg)] px-6 text-center">
        {loadError ? (
          <>
            <XCircle size={24} className="text-[var(--color-warning-fg)]" />
            <p className="text-sm text-[var(--color-fg-dim)] max-w-sm">{loadError}</p>
            <Button variant="subtle" size="sm" onClick={() => navigate('/profile')}>Back to profile</Button>
          </>
        ) : (
          <>
            <Loader2 size={22} className="text-[var(--color-accent-fg)]" style={{ animation: 'spin 1s linear infinite' }} />
            <p className="text-sm text-[var(--color-fg-dim)]">Preparing your questions…</p>
          </>
        )}
      </div>
    )
  }

  const current = quiz.questions[idx]
  const selected = answers[idx] ?? null

  return (
    <div className="h-full overflow-y-auto bg-[var(--color-bg)] text-[var(--color-fg)]">
      <div className="max-w-xl mx-auto px-6 py-8">
        <button
          onClick={() => navigate('/profile')}
          className="inline-flex items-center gap-1.5 text-xs text-[var(--color-fg-faint)] hover:text-[var(--color-fg)] mb-6 transition-colors"
        >
          <ArrowLeft size={13} />
          Quit quiz
        </button>

        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Bot size={16} className="text-[var(--color-accent-fg)]" />
            <span className="text-sm font-medium">AI maturity assessment</span>
          </div>
          <Badge tone="neutral" size="sm">
            Question {idx + 1} / {total}
          </Badge>
        </div>

        {/* Progress bar */}
        <div className="w-full h-1 bg-[var(--color-surface-2)] rounded-full overflow-hidden mb-6">
          <div
            className="h-full bg-[var(--color-accent)] transition-all duration-300"
            style={{ width: `${((idx + 1) / total) * 100}%` }}
          />
        </div>

        <Card padding="lg">
          <div className="flex items-center justify-between mb-4">
            <Badge tone="accent" size="sm" dot>
              {{ L: 'Legal', F: 'Financial', C: 'Civic', S: 'Situational', H: 'Health' }[current.category] ?? current.category}
            </Badge>
            <div
              className={`flex items-center gap-1.5 text-xs tabular-nums
                ${timeLeft <= 3 ? 'text-[var(--color-danger)]' : 'text-[var(--color-fg-faint)]'}`}
            >
              <Clock size={12} />
              {timeLeft}s
            </div>
          </div>

          <h2 className="text-base font-medium leading-relaxed mb-5">
            {current.question}
          </h2>

          <div className="space-y-2">
            {current.options.map((opt, optIdx) => {
              const isPicked = selected === optIdx
              return (
                <button
                  key={optIdx}
                  onClick={() => pick(optIdx)}
                  disabled={selected !== null}
                  className={`w-full p-3 rounded-md border text-left text-sm transition-colors
                    ${
                      isPicked
                        ? 'bg-[var(--color-accent-soft)] border-[var(--color-accent)] text-[var(--color-fg)]'
                        : 'bg-[var(--color-surface-2)] border-[var(--color-line)] hover:bg-[var(--color-surface-3)] hover:border-[var(--color-line-strong)] text-[var(--color-fg)]'
                    }
                    disabled:cursor-not-allowed`}
                >
                  {opt}
                </button>
              )
            })}
          </div>
        </Card>

        <p className="mt-4 text-center text-[11px] text-[var(--color-fg-mute)]">
          Pass with {PASS_PERCENT}% or better. Up to 3 attempts per cooldown window.
        </p>
      </div>
    </div>
  )
}
