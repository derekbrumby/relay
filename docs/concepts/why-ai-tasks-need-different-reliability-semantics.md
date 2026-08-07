# Why AI tasks need different reliability semantics

An ordinary function has a comforting contract: given valid input, it either returns, throws, or times out. Inference adds a fourth class of outcome: it can return something that looks successful while being unusable.

## Nondeterminism changes retry meaning

Retrying a database read usually asks the same system the same question. Retrying a model call samples a new answer. That can recover from malformed output, but it can also change a decision. Relay therefore records each attempt independently and treats the final output as the result of a history, not an isolated function return.

## Schema correctness is not semantic correctness

A schema can prove that `confidence` is a number between zero and one. It cannot prove that an invoice total matches the document. Relay separates structural validation from a lightweight evaluation hook. Evaluation may accept, fail, or stop automation for human review.

## Retries can duplicate side effects

Workers crash, networks partition, and providers can finish a request after the caller times out. Durable workers therefore provide at-least-once execution. A task can run again even when the prior process made partial progress. Relay deliberately limits a task attempt to one AI generation and asks applications to place non-idempotent business effects after the run succeeds.

## Models and prompts regress independently

An output is not adequately explained by “we called the model.” The model, provider, task version, and prompt version are all part of the provenance. Relay persists them with attempts so teams can correlate a regression with the artifact that changed.

## Fallback is a policy, not an exception handler

A fallback model may have different latency, price, and behavior. Relay makes ordered fallback explicit, records the provider switch, and preserves failures from the primary. Operators can see that a result came from a different model rather than silently assuming equivalence.

## Some uncertainty should stop automation

Retries do not resolve every kind of uncertainty. A valid output with low confidence may be more dangerous than a hard failure. `review(reason)` turns this into an explicit non-terminal state with an auditable approve/reject decision.

The practical consequence is Relay's central principle: make the correct production behavior easier than the naive behavior. Validation, failure classification, retry limits, telemetry, and privacy are defaults of the execution model rather than reminders left to each feature engineer.
