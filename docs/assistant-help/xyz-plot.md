---
{"id":"xyz-plot","topic":"xyz-plot","studio":"image","summary":"XYZ plot axes, seed sources, Workflow Input visibility and copying plots into new chats."}
---
Choose a creation workflow. For each axis choose Type, Workflow target and values. Seed supports Studio and Qwen Turbo samplers, KSampler, KSamplerAdvanced and RandomNoise. A shared noise source controls all stages using it. Pick an individual source or All seed sources to apply the same seed to each. Linked fields retain their wiring.
Workflow Input uses the connected Prompt Studio Input's title, type, limits and choices. Both and Plot only are available. For two stages, try X and Y as Workflow Input targeting each stage's steps, then Z as Seed. Two axes cannot change the same field.
Copy plot beside Open composite and Open plot data opens a new chat with saved prompts, workflow inputs, LLM mode, axes and controls. Adjust them and press Start. Copying and reloading never generate or call the LLM. Results and progress stay in the original plot. Keep the original creation workflow and targets available.
