use std::io::{self, BufRead};
fn main(){
    for line in io::stdin().lock().lines() {
        if line.is_err(){break;}
        let v=voltgeist_transport::poll_xinput_slot(1);
        println!("{} {} {} {} {} {} {} {}", v.connected,v.left_stick_x,v.left_stick_y,v.right_stick_x,v.right_stick_y,v.left_trigger,v.right_trigger,v.pressed_buttons.join("|"));
    }
}
