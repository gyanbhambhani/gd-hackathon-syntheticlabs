"""Agentic population engine.

The architecture is layered: Architect (LLM) designs the population
structure, Sampler (code) instantiates distinct individuals, the
agentic Engine runs them through Gemini-driven decisions with
memory persistence, the Synthesizer reads the full trace, and the
Comparator runs the same population through multiple variants and
extracts deltas.

Code owns ONE thing: the economics layer. Numbers come from there;
everything else — positions, decisions, arguments — is reported by
Gemini through structured tool calls.
"""
