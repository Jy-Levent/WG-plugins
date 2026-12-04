__attribute__((import_module("whale_plugin"),import_name("input_size"))) extern int input_size(void);
__attribute__((import_module("whale_plugin"),import_name("input_byte"))) extern int input_byte(int);
__attribute__((import_module("whale_plugin"),import_name("output_byte"))) extern void output_byte(int);
__attribute__((export_name("run"))) int run(void){
/* Minimal pass gate; implement parsed input/settings for real requirements. */
 for(int i=0;i<input_size();i++) (void)input_byte(i);
 const char *out="{\"action\":\"pass\"}";
 for(int i=0;out[i];i++) output_byte((unsigned char)out[i]);return 0;
}
